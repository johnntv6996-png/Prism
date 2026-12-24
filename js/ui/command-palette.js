/**
 * @fileoverview Единая командная палитра Command Palette (Ctrl+K / Cmd+K — ТЗ 3, 12).
 * @module ui/ui/command-palette
 */

import { escapeHtml } from '../security/sanitizer.js';

export class CommandPaletteComponent {
  /**
   * @param {{
   *   commands: import('../core/command-registry.js').CommandRegistry,
   *   modalRoot?: HTMLElement | null
   * }} deps
   */
  constructor(deps) {
    this._commands = deps.commands;
    this._modalRoot = deps.modalRoot || (typeof document !== 'undefined' ? document.getElementById('prism-modal') : null);
  }

  open() {
    if (!this._modalRoot) return;
    this._modalRoot.hidden = false;

    const renderList = (query = '') => {
      const q = query.trim().toLowerCase();
      const items = this._commands
        .list()
        .filter((c) => !q || c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q));

      this._modalRoot.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Command Palette">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <strong>Command Palette</strong>
            <button type="button" class="btn-icon" id="cp-close">Esc</button>
          </div>
          <input type="text" id="cp-search" placeholder="Введите команду (переключить режим, создать точку, тема...)" value="${escapeHtml(query)}" autofocus />
          <div id="cp-results" style="margin-top:10px;display:flex;flex-direction:column;gap:4px;max-height:300px;overflow-y:auto;">
            ${items
              .map(
                (cmd) => `
              <button type="button" class="btn-secondary" data-cmd-id="${escapeHtml(cmd.id)}" style="display:flex;justify-content:space-between;text-align:left;">
                <span>${escapeHtml(cmd.title)}</span>
                <span style="color:var(--text-muted);font-family:var(--font-mono);font-size:11px;">${escapeHtml(cmd.shortcut || cmd.category || '')}</span>
              </button>
            `
              )
              .join('') || '<div style="color:var(--text-muted);padding:8px;">Команды не найдены</div>'}
          </div>
        </div>
      `;

      const searchInput = this._modalRoot.querySelector('#cp-search');
      searchInput?.focus();
      searchInput?.setSelectionRange(query.length, query.length);

      searchInput?.addEventListener('input', (e) => {
        renderList(e.target.value);
      });

      this._modalRoot.querySelector('#cp-close')?.addEventListener('click', () => this.close());

      this._modalRoot.querySelectorAll('[data-cmd-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-cmd-id');
          this.close();
          if (id) await this._commands.execute(id);
        });
      });
    };

    this._modalRoot.onclick = (e) => {
      if (e.target === this._modalRoot) this.close();
    };

    renderList('');
  }

  close() {
    if (!this._modalRoot) return;
    this._modalRoot.hidden = true;
    this._modalRoot.innerHTML = '';
  }
}
