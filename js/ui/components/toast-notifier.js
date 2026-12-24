/**
 * @fileoverview Ненавязчивые уведомления (Toast) для событий обновления статики GitHub Pages,
 * детектора зацикливания и резервного копирования (ТЗ 8, 10, 14).
 * @module ui/components/toast-notifier
 */

import { escapeHtml } from '../../security/sanitizer.js';

export class ToastNotifier {
  constructor() {
    this._host = null;
  }

  _ensureHost() {
    if (this._host || typeof document === 'undefined') return this._host;
    const host = document.createElement('div');
    host.id = 'prism-toast-host';
    host.setAttribute('aria-live', 'polite');
    host.style.cssText =
      'position:fixed;bottom:56px;right:16px;z-index:1200;display:flex;flex-direction:column;gap:8px;max-width:340px;';
    document.body.appendChild(host);
    this._host = host;
    return host;
  }

  /**
   * Показывает всплывающее уведомление.
   * @param {string} message
   * @param {{ type?: 'info'|'warn'|'error', durationMs?: number }} [options]
   */
  show(message, options = {}) {
    const host = this._ensureHost();
    if (!host) return;

    const { type = 'info', durationMs = 4500 } = options;
    const toast = document.createElement('div');
    toast.className = 'message-card';
    toast.style.cssText = 'margin:0;box-shadow:var(--shadow-md);font-size:12px;';
    toast.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <span>${escapeHtml(message)}</span>
        <button type="button" class="btn-icon" aria-label="Закрыть">✕</button>
      </div>
    `;

    if (type === 'error') {
      toast.style.borderColor = 'var(--status-error)';
    } else if (type === 'warn') {
      toast.style.borderColor = 'var(--status-paused)';
    }

    const dismiss = () => toast.remove();
    toast.querySelector('button')?.addEventListener('click', dismiss, { once: true });
    host.appendChild(toast);

    if (durationMs > 0) {
      setTimeout(dismiss, durationMs);
    }
  }
}
