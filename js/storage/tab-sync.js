/**
 * @fileoverview Межвкладочная синхронизация метаданных и блокировка параллельных записей
 * через BroadcastChannel без передачи расшифрованных секретов Vault (ТЗ 10).
 * @module storage/tab-sync
 */

export const TAB_SYNC_CHANNEL = 'prism_studio_sync_v1';

export class TabSyncCoordinator {
  /**
   * @param {{
   *   channelName?: string,
   *   onRemoteUpdate?: (msg: { type: string, entityId: string, senderTabId: string, timestamp: number }) => void
   * }} [options]
   */
  constructor(options = {}) {
    this._tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this._onRemoteUpdate = options.onRemoteUpdate || null;
    /** @type {Set<string>} */
    this._activeLocks = new Set();
    /** @type {BroadcastChannel|null} */
    this._channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(options.channelName || TAB_SYNC_CHANNEL)
        : null;

    if (this._channel) {
      this._channel.onmessage = (event) => this._handleMessage(event.data);
    }
  }

  get tabId() {
    return this._tabId;
  }

  /**
   * Публикует уведомление об изменении метаданных (строго отфильтровывая любые секреты Vault).
   * @param {string} type
   * @param {string} entityId
   */
  notifyMetadataChanged(type, entityId) {
    if (!this._channel) return;
    if (/secret|vault|key|password|token/i.test(type)) {
      throw new Error('Запрещена передача секретов Vault между вкладками (ТЗ 10).');
    }
    this._channel.postMessage({
      type,
      entityId: String(entityId || ''),
      senderTabId: this._tabId,
      timestamp: Date.now()
    });
  }

  /**
   * Выполняет операцию записи с защитой от параллельных конфликтов через Web Locks API (если доступен).
   * @template T
   * @param {string} lockKey
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  async withWriteLock(lockKey, task) {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request(`prism-lock:${lockKey}`, async () => task());
    }

    while (this._activeLocks.has(lockKey)) {
      await new Promise((r) => setTimeout(r, 10));
    }
    this._activeLocks.add(lockKey);
    try {
      return await task();
    } finally {
      this._activeLocks.delete(lockKey);
    }
  }

  _handleMessage(data) {
    if (!data || data.senderTabId === this._tabId) return;
    // Игнорируем любые попытки передать секреты
    if ('decryptedSecrets' in data || 'masterPassword' in data || 'apiKey' in data) {
      return;
    }
    this._onRemoteUpdate?.(data);
  }

  close() {
    if (this._channel) {
      this._channel.close();
      this._channel = null;
    }
  }
}
