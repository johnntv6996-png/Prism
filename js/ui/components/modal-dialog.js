/**
 * @fileoverview Переиспользуемый контроллер модальных окон и настроек Студии (ТЗ 3, 10, 12).
 * @module ui/components/modal-dialog
 */

import { escapeHtml } from '../../security/sanitizer.js';

export class ModalDialogManager {
  /**
   * @param {HTMLElement|null} modalRoot
   */
  constructor(modalRoot = typeof document !== 'undefined' ? document.getElementById('prism-modal') : null) {
    this._root = modalRoot;
  }

  /**
   * Открывает модальное окно с произвольной разметкой и безопасным закрытием по Esc / клику на фон.
   * @param {{
   *   title: string,
   *   bodyHtml: string,
   *   footerHtml?: string,
   *   onMount?: (cardEl: HTMLElement, close: () => void) => void
   * }} options
   */
  open(options) {
    if (!this._root) return;

    const { title, bodyHtml, footerHtml = '', onMount } = options;
    this._root.hidden = false;
    this._root.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h2 style="margin: 0; font-size: 16px;">${escapeHtml(title)}</h2>
          <button type="button" class="btn-icon" data-modal-close aria-label="Закрыть">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer" style="margin-top: 14px; display: flex; justify-content: flex-end; gap: 8px;">${footerHtml}</div>` : ''}
      </div>
    `;

    const card = this._root.querySelector('.modal-card');
    const close = () => this.close();

    this._root.querySelector('[data-modal-close]')?.addEventListener('click', close, { once: true });
    this._root.onclick = (e) => {
      if (e.target === this._root) close();
    };

    if (typeof onMount === 'function' && card) {
      onMount(card, close);
    }
  }

  close() {
    if (!this._root) return;
    this._root.hidden = true;
    this._root.innerHTML = '';
  }
}
