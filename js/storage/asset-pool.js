/**
 * @fileoverview Контентно-адресуемое хранилище файлов комнаты (Asset Pool) с дедупликацией по SHA-256
 * и сборщиком мусора (Vacuum — ТЗ 1, 9, 10).
 * @module storage/asset-pool
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';

/**
 * Вычисляет контрольную сумму SHA-256 в hex-формате через Web Crypto API.
 * @param {ArrayBuffer|Uint8Array|string} input
 * @returns {Promise<string>}
 */
export async function computeSha256Hex(input) {
  let bytes;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new TypeError('Неподдерживаемый тип данных для SHA-256.');
  }

  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class AssetPool {
  /**
   * @param {import('./idb-adapter.js').IdbAdapter} adapter
   */
  constructor(adapter) {
    this._adapter = adapter;
  }

  /**
   * Сохраняет бинарный или текстовый файл с автоматической дедупликацией по SHA-256 (ТЗ 9, 10).
   * @param {{
   *   name: string,
   *   mimeType: string,
   *   data: ArrayBuffer|Uint8Array|string,
   *   kind?: 'code'|'document'|'image'|'artifact'
   * }} fileInput
   */
  async storeAsset(fileInput) {
    const sha256 = await computeSha256Hex(fileInput.data);
    const existing = await this._adapter.get(STORAGE_DOMAINS.ASSET_BLOBS, sha256);

    const size =
      typeof fileInput.data === 'string'
        ? new TextEncoder().encode(fileInput.data).byteLength
        : fileInput.data.byteLength;

    if (existing) {
      return {
        id: sha256,
        sha256,
        name: fileInput.name,
        mimeType: fileInput.mimeType || existing.mimeType,
        kind: fileInput.kind || existing.kind || 'document',
        size: existing.size,
        deduplicated: true
      };
    }

    const record = {
      id: sha256,
      sha256,
      name: fileInput.name,
      mimeType: fileInput.mimeType || 'application/octet-stream',
      kind: fileInput.kind || 'document',
      size,
      createdAt: Date.now(),
      data: fileInput.data
    };

    await this._adapter.put(STORAGE_DOMAINS.ASSET_BLOBS, record);

    return {
      id: sha256,
      sha256,
      name: record.name,
      mimeType: record.mimeType,
      kind: record.kind,
      size: record.size,
      deduplicated: false
    };
  }

  async getAssetBlob(sha256) {
    return this._adapter.get(STORAGE_DOMAINS.ASSET_BLOBS, sha256);
  }

  /**
   * Сборщик мусора (Vacuum): удаляет бинарные объекты, на которые больше не ссылается ни одна комната (ТЗ 10).
   * @param {Set<string>|string[]} referencedHashes
   * @returns {Promise<{ removedCount: number, freedBytes: number }>}
   */
  async vacuum(referencedHashes) {
    const keepSet = referencedHashes instanceof Set ? referencedHashes : new Set(referencedHashes || []);
    const allBlobs = await this._adapter.getAll(STORAGE_DOMAINS.ASSET_BLOBS);

    let removedCount = 0;
    let freedBytes = 0;

    for (const blob of allBlobs) {
      if (!keepSet.has(blob.id)) {
        freedBytes += Number(blob.size || 0);
        await this._adapter.delete(STORAGE_DOMAINS.ASSET_BLOBS, blob.id);
        removedCount += 1;
      }
    }

    return { removedCount, freedBytes };
  }
}
