// ==========================================
// КОМПОНЕНТ: ПРАВАЯ ПАНЕЛЬ УЧАСТНИКОВ + DRAG&DROP + ПКМ (ТЗ 6.1–6.3)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATUS_META = {
  active: { label: 'Активен', cls: 'st-active', next: 'mention' },
  mention: { label: 'Только по @', cls: 'st-mention', next: 'muted' },
  muted: { label: 'На паузе', cls: 'st-muted', next: 'active' },
  error: { label: 'Ошибка / Лимит', cls: 'st-error', next: 'active' }
};

export const SidebarView = {
  _draggedAgentId: null,

  init() {
    document.getElementById('btnAddAgentToRoom').onclick = () => {
      EventBus.emit('ui:open-add-to-room');
    };

    const closeMobile = () => {
      document.getElementById('participantsSidebar').classList.remove('open');
      document.getElementById('sidebarBackdrop').classList.remove('open');
    };
    document.getElementById('btnCloseSidebar').onclick = closeMobile;
    document.getElementById('sidebarBackdrop').onclick = closeMobile;

    document.addEventListener('click', (e) => {
      const menu = document.getElementById('participantContextMenu');
      if (menu && !menu.hidden && !e.target.closest('#participantContextMenu')) {
        menu.hidden = true;
      }
    });

    EventBus.on('room:updated', () => this.render());
    EventBus.on('state:loaded', () => this.render());
    EventBus.on('state:reset', () => this.render());
    EventBus.on('room:speaking-changed', () => this.render());
    EventBus.on('room:cooldown-tick', () => this.render());

    this.render();
  },

  render() {
    const listEl = document.getElementById('participantsList');
    if (!listEl) return;

    const judgeId = AppState.data.room.judgeId;
    const speakingId = AppState.session.speakingAgentId;

    // 1. Карточка Пользователя (всегда сверху)
    let html = `
      <div class="participant-card" data-p-id="user" style="cursor:default;">
        <div class="p-card-top">
          <div class="p-name">👤 Пользователь ${judgeId === 'user' ? '<span class="judge-tag">⚖️ Судья</span>' : ''}</div>
          <span class="status-pill st-active">Человек</span>
        </div>
        <div class="p-meta">
          <span>Приоритет управления</span>
          <button type="button" class="msg-act-btn" data-menu-btn="user" title="Меню">⋮</button>
        </div>
      </div>
    `;

    // 2. Карточки ИИ-участников в порядке очереди
    for (const part of AppState.data.room.participants) {
      const agent = AppState.data.agents.find(a => a.id === part.agentId);
      if (!agent) continue;

      const role = AppState.data.prompts.find(r => r.id === agent.roleId);
      const st = STATUS_META[part.status] || STATUS_META.active;
      const isJudge = judgeId === agent.id;
      const isSpeaking = speakingId === agent.id;

      const cdEnd = AppState.session.cooldownTimers[agent.id];
      const cdLeft = cdEnd ? Math.max(0, Math.ceil((cdEnd - Date.now()) / 1000)) : 0;

      let stateText = st.label;
      if (isSpeaking) stateText = 'Печатает...';
      else if (cdLeft > 0) stateText = `Пауза ${cdLeft}с`;

      html += `
        <div class="participant-card ${isSpeaking ? 'speaking' : ''}" draggable="true" data-agent-id="${agent.id}">
          <div class="p-card-top">
            <div class="p-name" title="@${esc(agent.name)}">
              <span>⋮⋮</span>
              <span>@${esc(agent.name)}</span>
              ${isJudge ? '<span class="judge-tag">⚖️ Судья</span>' : ''}
            </div>
            <span class="status-pill ${st.cls}" data-cycle-status="${agent.id}" title="Нажмите, чтобы сменить статус">${stateText}</span>
          </div>
          <div class="p-meta">
            <span>${esc(role?.name || 'Своя роль')} · ~${agent.stats.tokensUsed} ток.</span>
            <button type="button" class="msg-act-btn" data-menu-btn="${agent.id}" title="Меню">⋮</button>
          </div>
          ${part.status === 'error' && part.errorReason ? `<div style="font-size:11px; color:var(--danger);">${esc(part.errorReason)}</div>` : ''}
        </div>
      `;
    }

    listEl.innerHTML = html;
    this.bindCardEvents(listEl);
  },
  bindCardEvents(listEl) {
    // Быстрое переключение статуса по клику на бейдж
    listEl.querySelectorAll('[data-cycle-status]').forEach(pill => {
      pill.onclick = (e) => {
        e.stopPropagation();
        const id = pill.dataset.cycleStatus;
        const part = AppState.data.room.participants.find(p => p.agentId === id);
        if (!part) return;
        const next = (STATUS_META[part.status] || STATUS_META.active).next;
        part.status = next;
        delete part.errorReason;
        Storage.save();
        this.render();
      };
    });

    // Открытие контекстного меню по ПКМ или кнопке ⋮
    listEl.querySelectorAll('[data-agent-id]').forEach(card => {
      const id = card.dataset.agentId;
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.openContextMenu(id, e.clientX, e.clientY);
      });

      // Drag-and-Drop сортировка очереди (ТЗ 6.1)
      card.addEventListener('dragstart', () => {
        this._draggedAgentId = id;
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        this._draggedAgentId = null;
        card.classList.remove('dragging');
      });
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
      });
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!this._draggedAgentId || this._draggedAgentId === id) return;
        const list = AppState.data.room.participants;
        const fromIdx = list.findIndex(p => p.agentId === this._draggedAgentId);
        const toIdx = list.findIndex(p => p.agentId === id);
        if (fromIdx < 0 || toIdx < 0) return;

        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        Storage.save();
        this.render();
      });
    });

    const userCard = listEl.querySelector('[data-p-id="user"]');
    if (userCard) {
      userCard.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.openContextMenu('user', e.clientX, e.clientY);
      });
    }

    listEl.querySelectorAll('[data-menu-btn]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const rect = btn.getBoundingClientRect();
        this.openContextMenu(btn.dataset.menuBtn, rect.left - 160, rect.bottom + 4);
      };
    });
  },

  openContextMenu(targetId, x, y) {
    const menu = document.getElementById('participantContextMenu');
    if (!menu) return;

    if (targetId === 'user') {
      menu.innerHTML = `
        <button type="button" data-act="judge">⚖️ Назначить Пользователя Судьёй</button>
      `;
    } else {
      menu.innerHTML = `
        <button type="button" data-act="private">💬 Спросить лично (ЛС)</button>
        <button type="button" data-act="judge">⚖️ Назначить Судьёй</button>
        <button type="button" data-act="st_active">🟢 Статус: Активен</button>
        <button type="button" data-act="st_mention">🔵 Статус: Только по @</button>
        <button type="button" data-act="st_muted">⏸ Статус: На паузе</button>
        <button type="button" data-act="config">⚙️ Настроить роль / лимиты</button>
        <button type="button" data-act="preview">👁 Итоговый промпт</button>
        <button type="button" data-act="remove" class="danger">✕ Убрать из комнаты</button>
      `;
    }

    menu.hidden = false;
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - 220)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - 280)) + 'px';

    menu.onclick = (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      menu.hidden = true;
      const act = btn.dataset.act;

      if (act === 'judge') {
        AppState.data.room.judgeId = targetId;
        Storage.save();
        this.render();
        EventBus.emit('toast', { text: 'Судья комнаты обновлён', type: 'success' });
        return;
      }

      const part = AppState.data.room.participants.find(p => p.agentId === targetId);
      if (!part) return;

      if (act === 'private') {
        if (!AppState.data.room.privateChats[targetId]) {
          AppState.data.room.privateChats[targetId] = { open: true, messages: [] };
        } else {
          AppState.data.room.privateChats[targetId].open = true;
        }
        Storage.save();
        AppState.setActiveTab(targetId);
      } else if (act.startsWith('st_')) {
        part.status = act.slice(3);
        delete part.errorReason;
        Storage.save();
        this.render();
      } else if (act === 'config') {
        EventBus.emit('ui:open-settings', { tab: 2, editAgentId: targetId });
      } else if (act === 'preview') {
        EventBus.emit('ui:open-prompt-preview', targetId);
      } else if (act === 'remove') {
        AppState.data.room.participants = AppState.data.room.participants.filter(p => p.agentId !== targetId);
        if (AppState.data.room.judgeId === targetId) AppState.data.room.judgeId = 'user';
        Storage.save();
        this.render();
      }
    };
  }
};

