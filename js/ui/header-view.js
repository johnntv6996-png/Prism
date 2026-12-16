// ==========================================
// КОМПОНЕНТ: ВЕРХНЯЯ ШАПКА (ТЗ 8.1)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';
import { Orchestrator } from '../engine/orchestrator.js';

const THEME_KEY = 'prism_theme_v2';

export const HeaderView = {
  init() {
    const savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
    document.documentElement.dataset.theme = savedTheme;

    const roomTitle = document.getElementById('roomTitle');
    if (roomTitle) {
      roomTitle.textContent = AppState.data.room.title || 'Общая комната';
    }

    document.getElementById('btnTogglePin').onclick = () => {
      const panel = document.getElementById('smartPinPanel');
      const input = document.getElementById('smartPinInput');
      panel.hidden = !panel.hidden;
      if (!panel.hidden && input) {
        input.value = AppState.data.room.smartPin || '';
        input.focus();
      }
    };

    document.getElementById('btnClosePin').onclick = () => {
      document.getElementById('smartPinPanel').hidden = true;
    };

    document.getElementById('btnSavePin').onclick = () => {
      const val = document.getElementById('smartPinInput').value;
      AppState.data.room.smartPin = val;
      Storage.save();
      EventBus.emit('toast', { text: 'Умный Закреп обновлён', type: 'success' });
    };

    document.getElementById('btnCheckpoints').onclick = () => {
      EventBus.emit('ui:open-checkpoints');
    };

    document.getElementById('btnSummarize').onclick = () => {
      Orchestrator.summarizeHistory();
    };

    document.getElementById('btnThemeToggle').onclick = () => {
      const cur = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = cur;
      localStorage.setItem(THEME_KEY, cur);
    };

    document.getElementById('btnOpenSettings').onclick = () => {
      EventBus.emit('ui:open-settings', { tab: 0 });
    };

    document.getElementById('btnToggleSidebar').onclick = () => {
      document.getElementById('participantsSidebar').classList.add('open');
      document.getElementById('sidebarBackdrop').classList.add('open');
    };

    EventBus.on('room:status', ({ text, busy }) => {
      const badge = document.getElementById('roundStatusBadge');
      if (!badge) return;
      badge.textContent = text || 'Готов к работе';
      badge.classList.toggle('busy', Boolean(busy));
    });

    EventBus.on('state:loaded', () => {
      if (roomTitle) roomTitle.textContent = AppState.data.room.title || 'Общая комната';
    });
  }
};
