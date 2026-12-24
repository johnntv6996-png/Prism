/**
 * @fileoverview Контентно-адресуемый пул ассетов с дедупликацией по SHA-256 и Vacuum (ТЗ 9, 10).
 * @module storage/asset-pool
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';

export async function computeSha256Hex(bufferOrString) {
  const bytes =
    typeof bufferOrString === 'string'
      ? new TextEncoder().encode(bufferOrString)
      : bufferOrString instanceof Uint8Array
      ? bufferOrString
      : new Uint8Array(bufferOrString);

  if (globalThis.crypto?.subtle) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export class AssetPool {
  constructor(adapter) {
    this._adapter = adapter;
  }

  async putAsset({ name, mimeType = 'text/plain', data, textContent = null }) {
    const rawBytes =
      data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : data instanceof Uint8Array
        ? data
        : new TextEncoder().encode(String(textContent ?? data ?? ''));

    const sha256 = await computeSha256Hex(rawBytes);
    const existing = await this._adapter.get(STORAGE_DOMAINS.ASSET_BLOBS, sha256);

    if (existing) {
      return {
        sha256,
        name: name || existing.name,
        mimeType: existing.mimeType,
        size: existing.size,
        textContent: existing.textContent ?? textContent,
        deduplicated: true
      };
    }

    const decodedText =
      textContent !== null
        ? textContent
        : mimeType.startsWith('text/') || /json|javascript|xml|svg|csv|markdown/.test(mimeType)
        ? new TextDecoder('utf-8').decode(rawBytes)
        : null;

    const record = {
      id: sha256,
      sha256,
      name: String(name || `asset-${sha256.slice(0, 8)}`),
      mimeType,
      size: rawBytes.byteLength,
      bytes: Array.from(rawBytes),
      textContent: decodedText,
      createdAt: Date.now()
    };

    await this._adapter.put(STORAGE_DOMAINS.ASSET_BLOBS, record);

    return {
      sha256,
      name: record.name,
      mimeType: record.mimeType,
      size: record.size,
      textContent: record.textContent,
      deduplicated: false
    };
  }

  async getAsset(sha256) {
    const rec = await this._adapter.get(STORAGE_DOMAINS.ASSET_BLOBS, sha256);
    if (!rec) return null;
    return {
      ...rec,
      uint8Array: new Uint8Array(rec.bytes || [])
    };
  }

  async vacuum(allWorkspaces = []) {
    const referenced = new Set();
    for (const ws of allWorkspaces) {
      for (const asset of ws.assets || []) {
        if (asset.sha256) referenced.add(asset.sha256);
      }
      for (const msg of ws.messages || []) {
        for (const att of msg.attachments || []) {
          if (att.sha256) referenced.add(att.sha256);
        }
      }
    }

    const allBlobs = await this._adapter.getAll(STORAGE_DOMAINS.ASSET_BLOBS);
    let removedCount = 0;
    let freedBytes = 0;

    for (const blob of allBlobs) {
      if (!referenced.has(blob.sha256)) {
        freedBytes += Number(blob.size || 0);
        await this._adapter.delete(STORAGE_DOMAINS.ASSET_BLOBS, blob.id);
        removedCount += 1;
      }
    }

    return { removedCount, freedBytes };
  }
}

export const AssetPoolManager = AssetPool;
