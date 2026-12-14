// ==========================================
// ХРАНИЛИЩЕ НАСТРОЕК
// ==========================================

import { DEFAULT_STATE } from '/Prism/core/presets.js';

const STORAGE_KEY = 'prism_state_v1';

function merge(saved) {
  const d = structuredClone(DEFAULT_STATE);
  const s = { ...d, ...saved };
  s.github = { ...d.github, ...(saved.github || {}) };
  s.roles = { ...d.roles, ...(saved.roles || {}) };
  s.projects = { ...d.projects, ...(saved.projects || {}) };
  s.workspace = { ...d.workspace, ...(saved.workspace || {}) };
  return s;
}

export const Storage = {
  state: null,
  isSaving: false,

  init() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        this.state = merge(JSON.parse(raw));
      } catch (e) {
        console.warn('Ошибка чтения настроек, загружен дефолт:', e);
        this.state = structuredClone(DEFAULT_STATE);
      }
    } else {
      this.state = structuredClone(DEFAULT_STATE);
    }
    if (!raw) this.save();
  },

  save() {
    if (this.isSaving) return;
    this.isSaving = true;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (e) {
      if (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014) {
        this.cleanupOldData();
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
          window.dispatchEvent(new CustomEvent('storage-error', { detail: 'Часть старых данных была удалена для освобождения места.' }));
        } catch (e2) {
          window.dispatchEvent(new CustomEvent('storage-error', { detail: 'Память браузера переполнена. Удалите старые чаты или проекты вручную.' }));
        }
      } else {
        console.error('Ошибка сохранения:', e);
        window.dispatchEvent(new CustomEvent('storage-error', { detail: e.message }));
      }
    } finally {
      this.isSaving = false;
    }
  },

  cleanupOldData() {
    try {
      if (this.state.backups) {
        for (const model in this.state.backups) {
          if (this.state.backups[model].length > 5) {
            this.state.backups[model] = this.state.backups[model].slice(0, 5);
          }
        }
      }
    } catch (e) {
      console.warn('Не удалось очистить старые данные:', e);
    }
  },

  reset() {
    this.state = structuredClone(DEFAULT_STATE);
    this.save();
  },

  exportJson(includeSecrets = false) {
    const copy = structuredClone(this.state);
    if (!includeSecrets) {
      copy.github.token = '';
      copy.providers.forEach((p) => (p.apiKeys = []));
    }
    const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'prism_config.json';
    a.click();
    URL.revokeObjectURL(a.href);
  },

  async importJson(file) {
    try {
      const parsed = JSON.parse(await file.text());
      this.state = merge(parsed);
      this.save();
    } catch (e) {
      throw new Error(`Неверный формат файла: ${e.message}`);
    }
  }
};