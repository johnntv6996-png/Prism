/**
 * @fileoverview Адаптер IndexedDB с 4 изолированными доменами хранения, карантином битых записей
 * и in-memory фолбэком для Node.js / Private Browsing (ТЗ 10, 13).
 * @module storage/idb-adapter
 */

export const DB_NAME = 'prism_studio_v1';
export const DB_SCHEMA_VERSION = 1;

export const STORAGE_DOMAINS = Object.freeze({
  STUDIO_CONFIG: 'studio_config',
  WORKSPACES: 'workspaces',
  ASSET_BLOBS: 'asset_blobs',
  VAULT_SECRETS: 'vault_secrets',
  QUARANTINE: 'quarantine_records'
});

export class IdbAdapter {
  /**
   * @param {{ dbName?: string, schemaVersion?: number, forceMemory?: boolean }} [options]
   */
  constructor(options = {}) {
    this._dbName = options.dbName || DB_NAME;
    this._schemaVersion = options.schemaVersion || DB_SCHEMA_VERSION;
    this._forceMemory = Boolean(options.forceMemory) || typeof indexedDB === 'undefined';
    /** @type {IDBDatabase|null} */
    this._db = null;
    /** @type {Map<string, Map<string, any>>} */
    this._memStores = new Map();
    for (const store of Object.values(STORAGE_DOMAINS)) {
      this._memStores.set(store, new Map());
    }
  }

  /**
   * Открытие базы данных и инициализация 4 доменов хранения + карантина (ТЗ 10).
   */
  async open() {
    if (this._forceMemory) {
      return this;
    }
    if (this._db) {
      return this;
    }

    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {});
    }

    this._db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(this._dbName, this._schemaVersion);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        for (const storeName of Object.values(STORAGE_DOMAINS)) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Ошибка открытия IndexedDB.'));
    });

    return this;
  }

  /**
   * Чтение записи по ключу.
   * @param {string} storeName
   * @param {string} id
   */
  async get(storeName, id) {
    await this.open();
    if (this._forceMemory) {
      const val = this._memStores.get(storeName)?.get(id);
      return val === undefined ? null : structuredClone(val);
    }

    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Атомарная запись или обновление объекта в домене (ТЗ 10, 15).
   * @param {string} storeName
   * @param {{ id: string, [key: string]: any }} record
   */
  async put(storeName, record) {
    if (!record || !record.id) {
      throw new TypeError(`Запись для "${storeName}" обязана содержать поле id.`);
    }
    await this.open();
    if (this._forceMemory) {
      this._memStores.get(storeName)?.set(record.id, structuredClone(record));
      return record;
    }

    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Удаление записи по id.
   * @param {string} storeName
   * @param {string} id
   */
  async delete(storeName, id) {
    await this.open();
    if (this._forceMemory) {
      this._memStores.get(storeName)?.delete(id);
      return;
    }

    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Получение всех записей домена.
   * @param {string} storeName
   * @returns {Promise<Array<any>>}
   */
  async getAll(storeName) {
    await this.open();
    if (this._forceMemory) {
      return Array.from(this._memStores.get(storeName)?.values() || []).map((v) => structuredClone(v));
    }

    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Помещение повреждённой записи в карантин вместо безвозвратного удаления (ТЗ 10).
   * @param {string} sourceStore
   * @param {any} rawRecord
   * @param {string} reason
   */
  async quarantine(sourceStore, rawRecord, reason) {
    const qRecord = {
      id: `quarantine-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sourceStore,
      reason: String(reason || 'Неизвестная ошибка целостности'),
      quarantinedAt: Date.now(),
      payload: rawRecord
    };
    await this.put(STORAGE_DOMAINS.QUARANTINE, qRecord);
    return qRecord;
  }

  /**
   * Полная очистка конкретного домена (используется для Panic Wipe — ТЗ 11).
   * @param {string} storeName
   */
  async clearStore(storeName) {
    await this.open();
    if (this._forceMemory) {
      this._memStores.get(storeName)?.clear();
      return;
    }

    return new Promise((resolve, reject) => {
      const tx = this._db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  close() {
    if (this._db) {
      this._db.close();
      this._db = null;
    }
  }
}
