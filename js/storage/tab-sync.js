/**
 * @fileoverview Межвкладочная синхронизация метаданных и блокировки записи без передачи секретов (ТЗ 10).
 * @module storage/tab-sync
 */

export const TAB_SYNC_CHANNEL = 'prism_studio_sync_v1';

export class TabSyncCoordinator {
  constructor(options = {}) {
    this._tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this._channelName = options.channelName || TAB_SYNC_CHANNEL;
    this._onRemoteChange = options.onRemoteChange || null;
    this._channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(this._channelName) : null;

    if (this._channel) {
      this._channel.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.senderTabId === this._tabId) return;
        if (msg.type === 'vault_secrets' || msg.secret || msg.apiKey || msg.masterPassword) {
          return;
        }
        this._onRemoteChange?.(msg);
      };
    }
  }

  get tabId() {
    return this._tabId;
  }

  broadcastChange(meta) {
    if (!meta || typeof meta !== 'object') return;
    if (meta.type === 'vault_secrets' || 'secret' in meta || 'apiKey' in meta || 'masterPassword' in meta) {
      throw new Error('Нарушение политики безопасности: передача секретов Vault между вкладками запрещена.');
    }

    if (this._channel) {
      this._channel.postMessage({
        type: String(meta.type || 'workspace'),
        entityId: String(meta.entityId || ''),
        senderTabId: this._tabId,
        timestamp: Date.now()
      });
    }
  }

  async withWriteLock(resourceName, fn) {
    const lockKey = `prism_lock_${resourceName}`;
    if (typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request(lockKey, async () => fn());
    }
    return fn();
  }

  close() {
    if (this._channel) {
      this._channel.close();
      this._channel = null;
    }
  }
}

export const TabSyncManager = TabSyncCoordinator;
