/**
 * @fileoverview Двухуровневый сейф секретов (Web Crypto Vault — ТЗ 10, 11).
 * @module security/crypto-vault
 */

import { STORAGE_DOMAINS } from '../storage/idb-adapter.js';

const VAULT_META_ID = '__vault_meta__';

export function maskSecret(secret) {
  const str = String(secret || '');
  if (!str) return '';
  if (str.length <= 8) return '••••';
  return `${str.slice(0, 3)}••••${str.slice(-4)}`;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(password, saltBytes) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWithMasterPassword(plainText, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    new TextEncoder().encode(String(plainText ?? ''))
  );
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    cipherText: bytesToBase64(new Uint8Array(cipherBuf))
  };
}

export async function decryptWithMasterPassword(envelope, password) {
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const cipher = base64ToBytes(envelope.cipherText);
  const aesKey = await deriveAesKey(password, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipher);
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Неверный мастер-пароль сейфа.');
  }
}

export class WebCryptoVault {
  constructor(adapter, options = {}) {
    this._adapter = adapter;
    this._autoLockMs = Number(options.autoLockMs ?? 15 * 60 * 1000);
    this._ramSecrets = new Map();
    this._encryptedMode = false;
    this._unlocked = true;
    this._masterPassword = null;
    this._lockTimer = null;
  }

  async init() {
    const meta = await this._adapter.get(STORAGE_DOMAINS.VAULT_SECRETS, VAULT_META_ID);
    if (meta && meta.encrypted) {
      this._encryptedMode = true;
      this._unlocked = false;
      return;
    }
    this._encryptedMode = false;
    this._unlocked = true;
    const all = await this._adapter.getAll(STORAGE_DOMAINS.VAULT_SECRETS);
    for (const rec of all) {
      if (rec.id !== VAULT_META_ID && typeof rec.value === 'string') {
        this._ramSecrets.set(rec.id, rec.value);
      }
    }
  }

  isEncryptedMode() {
    return this._encryptedMode;
  }

  isUnlocked() {
    return this._unlocked;
  }

  async enableMasterPassword(password) {
    if (!password || String(password).length < 4) {
      throw new Error('Мастер-пароль должен содержать минимум 4 символа.');
    }
    const verifier = await encryptWithMasterPassword('PRISM_VAULT_OK', password);
    await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
      id: VAULT_META_ID,
      encrypted: true,
      verifier,
      updatedAt: Date.now()
    });
    this._encryptedMode = true;
    this._unlocked = true;
    this._masterPassword = password;
    for (const [id, plainVal] of this._ramSecrets.entries()) {
      const envelope = await encryptWithMasterPassword(plainVal, password);
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id,
        encrypted: true,
        envelope,
        masked: maskSecret(plainVal)
      });
    }
    this._resetAutoLockTimer();
  }

  async unlock(password) {
    const meta = await this._adapter.get(STORAGE_DOMAINS.VAULT_SECRETS, VAULT_META_ID);
    if (!meta || !meta.encrypted) {
      this._unlocked = true;
      return true;
    }
    const check = await decryptWithMasterPassword(meta.verifier, password);
    if (check !== 'PRISM_VAULT_OK') {
      throw new Error('Неверный мастер-пароль сейфа.');
    }
    const all = await this._adapter.getAll(STORAGE_DOMAINS.VAULT_SECRETS);
    this._ramSecrets.clear();
    for (const rec of all) {
      if (rec.id === VAULT_META_ID) continue;
      if (rec.encrypted && rec.envelope) {
        const plain = await decryptWithMasterPassword(rec.envelope, password);
        this._ramSecrets.set(rec.id, plain);
      } else if (typeof rec.value === 'string') {
        this._ramSecrets.set(rec.id, rec.value);
      }
    }
    this._masterPassword = password;
    this._unlocked = true;
    this._resetAutoLockTimer();
    return true;
  }

  lock() {
    this._ramSecrets.clear();
    this._masterPassword = null;
    if (this._encryptedMode) {
      this._unlocked = false;
    }
    if (this._lockTimer) {
      clearTimeout(this._lockTimer);
      this._lockTimer = null;
    }
  }

  async setSecret(id, plainValue) {
    if (!this._unlocked) {
      throw new Error('Сейф заблокирован. Разблокируйте его мастер-паролем.');
    }
    const val = String(plainValue || '').trim();
    this._ramSecrets.set(id, val);
    if (this._encryptedMode && this._masterPassword) {
      const envelope = await encryptWithMasterPassword(val, this._masterPassword);
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id,
        encrypted: true,
        envelope,
        masked: maskSecret(val)
      });
    } else {
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id,
        encrypted: false,
        value: val,
        masked: maskSecret(val)
      });
    }
    this._resetAutoLockTimer();
  }

  getSecret(id) {
    if (!this._unlocked) return null;
    this._resetAutoLockTimer();
    return this._ramSecrets.get(id) ?? null;
  }

  getMaskedSecret(id) {
    const val = this._ramSecrets.get(id);
    return val ? maskSecret(val) : '';
  }

  async deleteSecret(id) {
    this._ramSecrets.delete(id);
    await this._adapter.delete(STORAGE_DOMAINS.VAULT_SECRETS, id);
  }

  async panicWipe() {
    this._ramSecrets.clear();
    this._masterPassword = null;
    this._encryptedMode = false;
    this._unlocked = true;
    if (this._lockTimer) {
      clearTimeout(this._lockTimer);
      this._lockTimer = null;
    }
    await this._adapter.clear(STORAGE_DOMAINS.VAULT_SECRETS);
  }

  _resetAutoLockTimer() {
    if (!this._encryptedMode || !this._autoLockMs || this._autoLockMs <= 0) return;
    if (this._lockTimer) clearTimeout(this._lockTimer);
    this._lockTimer = setTimeout(() => this.lock(), this._autoLockMs);
  }
}
