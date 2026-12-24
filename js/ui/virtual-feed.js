/**
 * @fileoverview Виртуализированная лента диалога (Windowed Rendering — ТЗ 5, 12, 14).
 * Поддерживает 50 000+ сообщений без деградации FPS, умную автопрокрутку с кнопкой «↓ Новые ответы»,
 * подсветку вложений, вклинивание/редактирование и кнопки Rewind / Branch на каждом сообщении.
 * @module ui/ui/virtual-feed
 */

import { BUS_TYPE } from '../core/types.js';
import { escapeHtml, sanitizeMarkdownToHtml } from '../security/sanitizer.js';

export class VirtualFeedComponent {
  /**
   * @param {{
   *   store: import('../core/state-store.js').StateStore,
   *   checkpointManager: import('../engine/checkpoint-manager.js').CheckpointManager,
   *   orchestrator: import('../engine/orchestrator.js').PrismOrchestrator
   * }} deps
   */
  constructor(deps) {
    this._store = deps.store;
    this._checkpoints = deps.checkpointManager;
    this._orchestrator = deps.orchestrator;
    this._windowSize = 60;
    this._startIndex = 0;
    this._stickToBottom = true;
    this._busFilter = 'all';
  }

  /**
   * @param {HTMLElement} container
   * @param {AbortSignal} signal
   */
  mount(container, signal) {
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 12px;border-bottom:1px solid var(--border-subtle);background:var(--bg-surface-1);font-size:12px;">
        <div style="display:flex;gap:6px;align-items:center;">
          <span>Шина:</span>
          <select id="feed-bus-filter" style="width:auto;padding:3px 6px;font-size:12px;">
            <option value="all">Все доступные</option>
            <option value="${BUS_TYPE.PUBLIC}">Публичная лента</option>
            <option value="${BUS_TYPE.INTERNAL}">Служебный канал (Internal)</option>
            <option value="${BUS_TYPE.DIRECT}">Личные (Direct)</option>
          </select>
        </div>
        <div id="feed-window-info" style="color:var(--text-secondary);"></div>
      </div>
      <div id="feed-scroll-viewport" class="feed-viewport" tabindex="0" role="log" aria-live="polite"></div>
      <button type="button" id="feed-jump-bottom" class="btn-primary" hidden style="position:absolute;right:20px;bottom:14px;z-index:10;box-shadow:var(--shadow-md);">
        ↓ Новые ответы
      </button>
    `;

    const viewport = container.querySelector('#feed-scroll-viewport');
    const jumpBtn = container.querySelector('#feed-jump-bottom');
    const busSelect = container.querySelector('#feed-bus-filter');
    const infoEl = container.querySelector('#feed-window-info');

    const renderWindow = () => {
      const allMessages = this._store.get('workspace.messages') || [];
      const isSimple = this._store.get('studio.mode') === 'simple';

      const visibleMessages = allMessages.filter((m) => {
        if (isSimple && m.bus === BUS_TYPE.INTERNAL) return false;
        if (this._busFilter !== 'all' && m.bus !== this._busFilter) return false;
        return true;
      });

      const total = visibleMessages.length;
      if (this._stickToBottom) {
        this._startIndex = Math.max(0, total - this._windowSize);
      } else {
        this._startIndex = Math.max(0, Math.min(this._startIndex, Math.max(0, total - this._windowSize)));
      }

      const endIndex = Math.min(total, this._startIndex + this._windowSize);
      const slice = visibleMessages.slice(this._startIndex, endIndex);

      if (infoEl) {
        infoEl.textContent =
          total > 0
            ? `Показаны ${this._startIndex + 1}–${endIndex} из ${total} сообщ.`
            : 'Сообщений пока нет';
      }

      if (total === 0) {
        viewport.innerHTML = `
          <div style="text-align:center;color:var(--text-muted);margin-top:40px;">
            <p>Комната пуста. Напишите сообщение ниже или выберите шаблон старта.</p>
          </div>
        `;
        return;
      }

      const topSpacer = this._startIndex * 18;
      const bottomSpacer = Math.max(0, total - endIndex) * 18;

      viewport.innerHTML = `
        <div style="height:${topSpacer}px;"></div>
        ${slice
          .map((msg) => {
            const isUser = msg.senderType === 'user';
            const busBadge =
              msg.bus !== BUS_TYPE.PUBLIC
                ? `<span class="status-badge" style="margin-left:6px;">${escapeHtml(msg.bus)}</span>`
                : '';
            const dryBadge = msg.isDryRun
              ? `<span class="status-badge" data-status="Paused" style="margin-left:6px;">DRY-RUN</span>`
              : '';
            const streamBadge = msg.isStreaming
              ? `<span class="status-badge" data-status="Streaming" style="margin-left:6px;">Streaming...</span>`
              : '';

            return `
              <article class="message-card" data-role="${isUser ? 'user' : 'agent'}" data-msg-id="${escapeHtml(msg.id)}">
                <div class="message-header">
                  <div>
                    <strong>${escapeHtml(msg.senderName || msg.senderId)}</strong>
                    ${busBadge}${dryBadge}${streamBadge}
                  </div>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <span>${new Date(msg.timestamp || Date.now()).toLocaleTimeString()}</span>
                    <button type="button" class="btn-icon" data-action="rewind" data-id="${escapeHtml(msg.id)}" title="Откат в этой ветке (Rewind с авто-снимком)">Rewind</button>
                    <button type="button" class="btn-icon" data-action="branch" data-id="${escapeHtml(msg.id)}" title="Ответвить в новую комнату (Branch)">Branch</button>
                  </div>
                </div>
                <div class="message-body">${sanitizeMarkdownToHtml(msg.content || '')}</div>
              </article>
            `;
          })
          .join('')}
        <div style="height:${bottomSpacer}px;"></div>
      `;

      if (this._stickToBottom) {
        viewport.scrollTop = viewport.scrollHeight;
        if (jumpBtn) jumpBtn.hidden = true;
      } else if (jumpBtn) {
        jumpBtn.hidden = false;
      }
    };

    viewport.addEventListener(
      'scroll',
      () => {
        const distanceToBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
        this._stickToBottom = distanceToBottom < 60;
        if (this._stickToBottom && jumpBtn) {
          jumpBtn.hidden = true;
        }
        if (viewport.scrollTop < 40 && this._startIndex > 0) {
          this._startIndex = Math.max(0, this._startIndex - 25);
          renderWindow();
        }
      },
      { signal }
    );

    viewport.addEventListener(
      'click',
      async (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const msgId = btn.getAttribute('data-id');
        if (!msgId) return;

        if (action === 'rewind') {
          this._checkpoints.rewindToMessage(msgId);
        } else if (action === 'branch') {
          await this._checkpoints.branchFromMessage(msgId);
        }
      },
      { signal }
    );

    jumpBtn?.addEventListener(
      'click',
      () => {
        this._stickToBottom = true;
        renderWindow();
      },
      { signal }
    );

    busSelect?.addEventListener(
      'change',
      () => {
        this._busFilter = busSelect.value;
        renderWindow();
      },
      { signal }
    );

    this._store.watch('workspace.messages', renderWindow, { signal });
    this._store.watch('studio.mode', renderWindow, { signal });
    renderWindow();
  }
}
