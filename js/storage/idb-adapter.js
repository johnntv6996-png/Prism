/**
 * @fileoverview Адаптер IndexedDB с 4 изолированными доменами и карантином (ТЗ 10).
 * Поддерживает прозрачный In-Memory режим для окружения Node.js и автотестов.
 * @module storage/idb-adapter
 */

export const DB_NAME = 'prism_studio_db';
export const DB_SCHEMA_VERSION = 1;

export const STORAGE_DOMAINS = Object.freeze({
  STUDIO_CONFIG: 'studio_config',
  WORKSPACES: 'workspaces',
  ASSET_BLOBS: 'asset_blobs',
  VAULT_SECRETS: 'vault_secrets',
  QUARANTINE: 'quarantine_records'
});

const ALL_STORES = Object.values(STORAGE_DOMAINS);

export class IdbAdapter {
  constructor(options = {}) {
    this._dbName = options.dbName || DB_NAME;
    this._version = options.version || DB_SCHEMA_VERSION;
    this._forceMemory = Boolean(options.inMemory || typeof indexedDB === 'undefined');
    this._db = null;
    this._memoryStores = new Map(ALL_STORES.map((name) => [name, new Map()]));
  }

  async open() {
    if (this._forceMemory) return this;
    if (this._db) return this;

    this._db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(this._dbName, this._version);

      request.onupgradeneeded = () => {
        const db = request.result;
        for (const storeName of ALL_STORES) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Ошибка открытия IndexedDB'));
    });

    return this;
  }

  async get(storeName, id) {
    this._assertStore(storeName);
    if (this._forceMemory) {
      const item = this._memoryStores.get(storeName).get(id);
      return item ? structuredClone(item) : null;
    }
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async getAll(storeName) {
    this._assertStore(storeName);
    if (this._forceMemory) {
      return Array.from(this._memoryStores.get(storeName).values()).map((v) => structuredClone(v));
    }
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async put(storeName, record) {
    this._assertStore(storeName);
    if (!record || typeof record !== 'object' || !record.id) {
      throw new Error(`Запись для "${storeName}" обязана содержать поле id.`);
    }
    if (this._forceMemory) {
      this._memoryStores.get(storeName).set(record.id, structuredClone(record));
      return record;
    }
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async delete(storeName, id) {
    this._assertStore(storeName);
    if (this._forceMemory) {
      this._memoryStores.get(storeName).delete(id);
      return;
    }
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async clear(storeName) {
    this._assertStore(storeName);
    if (this._forceMemory) {
      this._memoryStores.get(storeName).clear();
      return;
    }
    await this.open();
    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async moveToQuarantine(sourceStore, corruptRecord, reason) {
    const quarantineId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await this.put(STORAGE_DOMAINS.QUARANTINE, {
      id: quarantineId,
      sourceStore,
      reason: String(reason || 'Неизвестное повреждение схемы'),
      quarantinedAt: Date.now(),
      payload: corruptRecord
    });
    if (corruptRecord && typeof corruptRecord === 'object' && corruptRecord.id) {
      await this.delete(sourceStore, corruptRecord.id);
    }
    return quarantineId;
  }

  _assertStore(storeName) {
    if (!ALL_STORES.includes(storeName)) {
      throw new Error(`Неизвестный домен хранения IndexedDB: "${storeName}".`);
    }
  }
}

export const PrismIdbAdapter = IdbAdapter;
