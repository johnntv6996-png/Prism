// ==========================================
// ХРАНИЛИЩЕ И ГРАНУЛЯРНЫЙ ЭКСПОРТ/ИМПОРТ (ТЗ 1.3)
// ==========================================

import { EventBus } from './event-bus.js';
import { AppState, createInitialData } from './state.js';

const STORAGE_KEY = 'prism_messenger_v2';

export const Storage = {
  init() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        AppState.setData(parsed);
      } else {
        AppState.setData(createInitialData());
      }
    } catch (err) {
      console.error('[Storage] Ошибка загрузки данных:', err);
      AppState.setData(createInitialData());
    }
  },

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(AppState.data));
      EventBus.emit('storage:saved');
    } catch (err) {
      console.error('[Storage] Ошибка сохранения:', err);
      EventBus.emit('toast', {
        text: 'Ошибка сохранения в память браузера (возможно, превышен лимит localStorage)',
        type: 'error'
      });
    }
  },

  clearAll() {
    localStorage.removeItem(STORAGE_KEY);
    AppState.setData(createInitialData());
    AppState.session.activeTab = 'room';
    AppState.session.pendingFiles = [];
    EventBus.emit('state:reset');
  },

  // Гранулярный экспорт в JSON (ТЗ 1.3)
  exportJson(sections = { providers: true, prompts: true, agents: true, room: true }) {
    const payload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      sections: {}
    };

    if (sections.providers) {
      payload.sections.providers = structuredClone(AppState.data.providers);
      payload.sections.models = structuredClone(AppState.data.models);
    }
    if (sections.prompts) {
      payload.sections.prompts = structuredClone(AppState.data.prompts);
    }
    if (sections.agents) {
      payload.sections.agents = structuredClone(AppState.data.agents);
    }
    if (sections.room) {
      payload.sections.room = structuredClone(AppState.data.room);
    }

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `prism_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  },

  // Гранулярный импорт из JSON: mode = 'replace' | 'merge' (ТЗ 1.3)
  async importJson(file, mode = 'merge', sections = { providers: true, prompts: true, agents: true, room: true }) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const src = parsed.sections || parsed;

    const mergeById = (targetArr, incomingArr) => {
      const map = new Map(targetArr.map(item => [item.id, item]));
      for (const item of (incomingArr || [])) {
        if (item && item.id) map.set(item.id, item);
      }
      return Array.from(map.values());
    };

    if (sections.providers && Array.isArray(src.providers)) {
      if (mode === 'replace') {
        AppState.data.providers = src.providers;
        AppState.data.models = Array.isArray(src.models) ? src.models : [];
      } else {
        AppState.data.providers = mergeById(AppState.data.providers, src.providers);
        AppState.data.models = mergeById(AppState.data.models, src.models || []);
      }
    }

    if (sections.prompts && Array.isArray(src.prompts)) {
      AppState.data.prompts = mode === 'replace'
        ? src.prompts
        : mergeById(AppState.data.prompts, src.prompts);
    }

    if (sections.agents && Array.isArray(src.agents)) {
      AppState.data.agents = mode === 'replace'
        ? src.agents
        : mergeById(AppState.data.agents, src.agents);
    }

    if (sections.room && src.room && typeof src.room === 'object') {
      if (mode === 'replace') {
        AppState.data.room = { ...createInitialData().room, ...src.room };
      } else {
        AppState.data.room.messages = mergeById(AppState.data.room.messages, src.room.messages || []);
        AppState.data.room.checkpoints = mergeById(AppState.data.room.checkpoints, src.room.checkpoints || []);
        AppState.data.room.participants = mergeById(
          AppState.data.room.participants.map(p => ({ ...p, id: p.agentId })),
          (src.room.participants || []).map(p => ({ ...p, id: p.agentId }))
        ).map(({ agentId, status }) => ({ agentId, status }));
      }
    }

    this.save();
    EventBus.emit('state:loaded', AppState.data);
  }
};
