/**
 * @fileoverview Двухуровневый сейф секретов Web Crypto Vault (ТЗ 1, 10, 11).
 * Поддерживает Simple-хранение с маскировкой и Pro-шифрование мастер-паролем (AES-GCM 256-bit + PBKDF2)
 * с расшифровкой строго в RAM текущей вкладки, автоблокировкой и экстренным сбросом Panic Wipe.
 * @module security/crypto-vault
 */

import { STORAGE_DOMAINS } from '../storage/idb-adapter.js';

const PBKDF2_ITERATIONS = 210_000;

/**
 * Маскирует API-ключ для безопасного отображения в интерфейсе (sk-••••1234 — ТЗ 11).
 * @param {string} secret
 * @returns {string}
 */
export function maskSecret(secret) {
  const str = String(secret || '').trim();
  if (!str) return '';
  if (str.length <= 8) return '••••';
  return `${str.slice(0, 3)}••••${str.slice(-4)}`;
}

export class WebCryptoVault {
  /**
   * @param {import('../storage/idb-adapter.js').IdbAdapter} adapter
   * @param {{ autoLockMs?: number, onLockStateChange?: (locked: boolean) => void }} [options]
   */
  constructor(adapter, options = {}) {
    this._adapter = adapter;
    this._autoLockMs = Number(options.autoLockMs ?? 15 * 60 * 1000);
    this._onLockStateChange = options.onLockStateChange || null;

    // Расшифрованные секреты живут исключительно в RAM текущей вкладки (ТЗ 10, 11)
    /** @type {Map<string, string>} */
    this._ramSecrets = new Map();
    /** @type {CryptoKey|null} */
    this._derivedKey = null;
    this._saltBase64 = null;
    this._encryptedMode = false;
    this._locked = false;
    this._inactivityTimer = null;
  }

  get isLocked() {
    return this._locked;
  }

  get isEncryptedMode() {
    return this._encryptedMode;
  }

  /**
   * Инициализация сейфа при запуске приложения.
   */
  async init() {
    const meta = await this._adapter.get(STORAGE_DOMAINS.VAULT_SECRETS, '__vault_meta__');
    if (meta?.encrypted) {
      this._encryptedMode = true;
      this._saltBase64 = meta.salt;
      this._locked = true;
      this._ramSecrets.clear();
      this._onLockStateChange?.(true);
      return { encrypted: true, locked: true };
    }

    // Simple-режим: загрузка нешифрованных записей в RAM вкладки
    const all = await this._adapter.getAll(STORAGE_DOMAINS.VAULT_SECRETS);
    this._ramSecrets.clear();
    for (const rec of all) {
      if (rec.id === '__vault_meta__') continue;
      if (typeof rec.value === 'string') {
        this._ramSecrets.set(rec.id, rec.value);
      }
    }
    this._encryptedMode = false;
    this._locked = false;
    return { encrypted: false, locked: false };
  }

  /**
   * Включение шифрования мастер-паролем (AES-GCM 256-bit + PBKDF2) в Pro-режиме (ТЗ 11).
   * @param {string} masterPassword
   */
  async enableMasterPassword(masterPassword) {
    if (!masterPassword || String(masterPassword).length < 6) {
      throw new Error('Мастер-пароль должен содержать минимум 6 символов.');
    }

    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const saltB64 = bytesToBase64(salt);
    const key = await deriveAesGcmKey(masterPassword, salt);

    const verifierCipher = await encryptStringWithKey(key, 'PRISM_VAULT_OK');

    await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
      id: '__vault_meta__',
      encrypted: true,
      salt: saltB64,
      verifier: verifierCipher,
      updatedAt: Date.now()
    });

    this._derivedKey = key;
    this._saltBase64 = saltB64;
    this._encryptedMode = true;
    this._locked = false;

    // Перешифровываем все текущие секреты из RAM в IndexedDB
    for (const [secretId, plainVal] of this._ramSecrets.entries()) {
      const cipher = await encryptStringWithKey(key, plainVal);
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id: secretId,
        cipher,
        updatedAt: Date.now()
      });
    }

    this._touchActivityTimer();
    this._onLockStateChange?.(false);
  }

  /**
   * Разблокировка сейфа мастер-паролем в RAM текущей вкладки.
   * @param {string} masterPassword
   */
  async unlock(masterPassword) {
    const meta = await this._adapter.get(STORAGE_DOMAINS.VAULT_SECRETS, '__vault_meta__');
    if (!meta?.encrypted || !meta.salt) {
      this._locked = false;
      return true;
    }

    const salt = base64ToBytes(meta.salt);
    const key = await deriveAesGcmKey(masterPassword, salt);

    if (meta.verifier) {
      const check = await decryptStringWithKey(key, meta.verifier).catch(() => null);
      if (check !== 'PRISM_VAULT_OK') {
        throw new Error('Неверный мастер-пароль сейфа.');
      }
    }

    const all = await this._adapter.getAll(STORAGE_DOMAINS.VAULT_SECRETS);
    const nextMap = new Map();
    for (const rec of all) {
      if (rec.id === '__vault_meta__' || !rec.cipher) continue;
      const plain = await decryptStringWithKey(key, rec.cipher);
      nextMap.set(rec.id, plain);
    }

    this._derivedKey = key;
    this._ramSecrets = nextMap;
    this._locked = false;
    this._touchActivityTimer();
    this._onLockStateChange?.(false);
    return true;
  }

  /**
   * Блокировка сейфа и полная очистка ключей из RAM вкладки (ТЗ 11).
   */
  lock() {
    if (this._inactivityTimer) {
      clearTimeout(this._inactivityTimer);
      this._inactivityTimer = null;
    }
    this._derivedKey = null;
    this._ramSecrets.clear();
    if (this._encryptedMode) {
      this._locked = true;
      this._onLockStateChange?.(true);
    }
  }

  /**
   * Сохранение API-ключа или токена в сейф.
   * @param {string} secretId
   * @param {string} plainValue
   */
  async setSecret(secretId, plainValue) {
    if (this._encryptedMode && this._locked) {
      throw new Error('Сейф заблокирован. Введите мастер-пароль перед сохранением ключа.');
    }

    const cleanVal = String(plainValue || '').trim();
    this._ramSecrets.set(secretId, cleanVal);

    if (this._encryptedMode && this._derivedKey) {
      const cipher = await encryptStringWithKey(this._derivedKey, cleanVal);
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id: secretId,
        cipher,
        updatedAt: Date.now()
      });
    } else {
      await this._adapter.put(STORAGE_DOMAINS.VAULT_SECRETS, {
        id: secretId,
        value: cleanVal,
        updatedAt: Date.now()
      });
    }

    this._touchActivityTimer();
  }

  /**
   * Получение расшифрованного ключа из RAM вкладки.
   * @param {string} secretId
   * @returns {string|null}
   */
  getSecret(secretId) {
    if (this._encryptedMode && this._locked) {
      return null;
    }
    this._touchActivityTimer();
    return this._ramSecrets.get(secretId) ?? null;
  }

  /**
   * Возвращает список идентификаторов сохранённых ключей и их маскированные превью.
   */
  listMaskedSecrets() {
    const list = [];
    for (const [id, val] of this._ramSecrets.entries()) {
      list.push({ id, masked: maskSecret(val) });
    }
    return list;
  }

  async deleteSecret(secretId) {
    this._ramSecrets.delete(secretId);
    await this._adapter.delete(STORAGE_DOMAINS.VAULT_SECRETS, secretId);
  }

  /**
   * Экстренный сброс всех ключей из RAM и IndexedDB (Panic Wipe — ТЗ 11).
   */
  async panicWipe() {
    this.lock();
    this._ramSecrets.clear();
    this._derivedKey = null;
    this._encryptedMode = false;
    this._locked = false;
    await this._adapter.clearStore(STORAGE_DOMAINS.VAULT_SECRETS);
    this._onLockStateChange?.(false);
  }

  _touchActivityTimer() {
    if (!this._encryptedMode || this._locked || !this._autoLockMs) return;
    if (this._inactivityTimer) {
      clearTimeout(this._inactivityTimer);
    }
    this._inactivityTimer = setTimeout(() => {
      this.lock();
    }, this._autoLockMs);
  }
}

async function deriveAesGcmKey(password, saltBytes) {
  const subtle = globalThis.crypto.subtle;
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptStringWithKey(cryptoKey, plaintext) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    encoded
  );
  return {
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipherBuf))
  };
}

async function decryptStringWithKey(cryptoKey, payload) {
  const iv = base64ToBytes(payload.iv);
  const data = base64ToBytes(payload.data);
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    data
  );
  return new TextDecoder().decode(plainBuf);
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
