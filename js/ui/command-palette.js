/**
 * @fileoverview Единая командная палитра (Command Palette Ctrl+K / Cmd+K — ТЗ 3, 12).
 * @module ui/command-palette
 */

import { escapeHtml } from '../security/sanitizer.js';

export function mountCommandPalette({ container, commands, signal }) {
  if (!container) return { open: () => {}, close: () => {} };

  const renderList = (query = '') => {
    const q = query.trim().toLowerCase();
    const list = commands.listCommands().filter((c) => !q || c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q));
    const listEl = container.querySelector('#cp-results');
    if (!listEl) return;
    listEl.innerHTML = list
      .map(
        (c) => `
        <div class="autocomplete-item" data-cmd-id="${escapeHtml(c.id)}">
          <span>${escapeHtml(c.title)}</span>
          <code style="font-size:11px;color:var(--text-muted);">${escapeHtml(c.id)}</code>
        </div>
      `
      )
      .join('');
    listEl.querySelectorAll('[data-cmd-id]').forEach((el) => {
      el.addEventListener('click', async () => {
        close();
        await commands.execute(el.dataset.cmdId);
      });
    });
  };

  const open = () => {
    container.hidden = false;
    container.innerHTML = `
      <div class="palette-card" role="dialog" aria-label="Командная палитра">
        <input type="text" id="cp-search" placeholder="Введите команду или действие..." style="margin-bottom:8px;" />
        <div id="cp-results" style="max-height:300px;overflow-y:auto;"></div>
      </div>
    `;
    const searchInput = container.querySelector('#cp-search');
    renderList('');
    searchInput.focus();
    searchInput.addEventListener('input', () => renderList(searchInput.value));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });
    container.onclick = (e) => {
      if (e.target === container) close();
    };
  };

  const close = () => {
    container.hidden = true;
    container.innerHTML = '';
  };

  signal?.addEventListener('abort', close, { once: true });
  return { open, close };
}

export class CommandPaletteComponent {
  constructor(ctx) { this._api = mountCommandPalette(ctx); }
  open() { this._api.open(); }
  close() { this._api.close(); }
}
