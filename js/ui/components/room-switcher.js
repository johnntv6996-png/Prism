/**
 * @fileoverview Компонент управления комнатами (создание, переключение, дублирование, удаление, Ephemeral Room — ТЗ 5, 11).
 * @module ui/components/room-switcher
 */

import { createWorkspaceSchema } from '../../domain/schemas.js';
import { escapeHtml } from '../../security/sanitizer.js';

export class RoomSwitcherComponent {
  /**
   * @param {{
   *   store: import('../../core/state-store.js').StateStore,
   *   workspaceRepo?: import('../../storage/repositories.js').WorkspaceRepository
   * }} deps
   */
  constructor(deps) {
    this._store = deps.store;
    this._repo = deps.workspaceRepo || null;
  }

  /**
   * @param {HTMLElement} container
   * @param {AbortSignal} signal
   */
  mount(container, signal) {
    const render = async () => {
      const current = this._store.get('workspace');
      const savedList = this._repo ? await this._repo.list() : [];

      container.innerHTML = `
        <div class="panel-section" style="display: flex; flex-direction: column; gap: 8px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <strong>Комната (Workspace)</strong>
            <span class="status-badge">${current.ephemeral ? 'Приватная (RAM)' : 'IndexedDB'}</span>
          </div>
          <div style="display: flex; gap: 6px;">
            <input type="text" id="room-name-input" value="${escapeHtml(current.name)}" aria-label="Название комнаты" />
            <button type="button" class="btn-secondary" id="btn-room-rename">Ок</button>
          </div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn-secondary" id="btn-room-new">+ Новая</button>
            <button type="button" class="btn-secondary" id="btn-room-ephemeral">+ Приватная (RAM)</button>
            <button type="button" class="btn-secondary" id="btn-room-duplicate">Дублировать</button>
          </div>
          ${
            savedList.length > 0
              ? `
            <select id="room-select-list" aria-label="Список сохранённых комнат">
              ${savedList
                .map(
                  (r) =>
                    `<option value="${escapeHtml(r.id)}" ${r.id === current.id ? 'selected' : ''}>${escapeHtml(
                      r.name
                    )} (${r.messages?.length || 0} сообщ.)</option>`
                )
                .join('')}
            </select>
          `
              : ''
          }
        </div>
      `;

      container.querySelector('#btn-room-rename')?.addEventListener('click', async () => {
        const nextName = container.querySelector('#room-name-input')?.value.trim();
        if (!nextName) return;
        this._store.set('workspace.name', nextName);
        if (this._repo) await this._repo.save(this._store.get('workspace'));
        render();
      });

      container.querySelector('#btn-room-new')?.addEventListener('click', async () => {
        const fresh = createWorkspaceSchema({
          id: `room-${Date.now()}`,
          name: `Комната ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        });
        this._store.set('workspace', fresh);
        if (this._repo) await this._repo.save(fresh);
        render();
      });

      container.querySelector('#btn-room-ephemeral')?.addEventListener('click', () => {
        const eph = createWorkspaceSchema({
          id: `ephemeral-${Date.now()}`,
          name: 'Приватная комната (без записи)',
          ephemeral: true
        });
        this._store.set('workspace', eph);
        render();
      });

      container.querySelector('#btn-room-duplicate')?.addEventListener('click', async () => {
        const copy = structuredClone(this._store.get('workspace'));
        copy.id = `room-${Date.now()}`;
        copy.name = `${copy.name} (копия)`;
        copy.ephemeral = false;
        this._store.set('workspace', copy);
        if (this._repo) await this._repo.save(copy);
        render();
      });

      container.querySelector('#room-select-list')?.addEventListener('change', async (e) => {
        if (!this._repo) return;
        const found = await this._repo.getById(e.target.value);
        if (found) {
          this._store.set('workspace', found);
          render();
        }
      });
    };

    this._store.watch('workspace.id', render, { signal });
    render();
  }
}
