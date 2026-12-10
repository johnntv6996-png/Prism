import { DEFAULT_STATE } from './presets.js';

const STORAGE_KEY = 'ai_modular_state_v1';

export const Storage = {
  state: null,

  init() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        this.state = { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) };
      } catch {
        this.state = structuredClone(DEFAULT_STATE);
      }
    } else {
      this.state = structuredClone(DEFAULT_STATE);
    }
    this.save();
  },

  save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
  },

  reset() {
    this.state = structuredClone(DEFAULT_STATE);
    this.save();
  },

  exportJson(includeSecrets = true) {
    const copy = structuredClone(this.state);
    if (!includeSecrets) {
      copy.github.token = '';
      copy.providers.forEach((p) => (p.apiKeys = []));
    }
    const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ai_aggregator_config.json';
    a.click();
  },

  async importJson(file) {
    const parsed = JSON.parse(await file.text());
    this.state = { ...structuredClone(DEFAULT_STATE), ...parsed };
    this.save();
  }
};

