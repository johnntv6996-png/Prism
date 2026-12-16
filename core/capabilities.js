// ==========================================
// РЕЕСТР ВОЗМОЖНОСТЕЙ ПРОВАЙДЕРОВ (CAPABILITY UNION)
// ==========================================

import { Storage } from './storage.js';

export const CAPABILITY_DEFS = {
  thinking: {
    id: 'thinking',
    label: 'Глубокое мышление',
    icon: '🧠',
    description: 'Пошаговые рассуждения перед ответом (Reasoning / CoT)'
  },
  webSearch: {
    id: 'webSearch',
    label: 'Веб-поиск',
    icon: '🌐',
    description: 'Поиск актуальной информации в интернете'
  },
  vision: {
    id: 'vision',
    label: 'Анализ изображений',
    icon: '👁️',
    description: 'Распознавание скриншотов, схем и фото'
  },
  codeArtifacts: {
    id: 'codeArtifacts',
    label: 'Работа с кодом и файлами',
    icon: '💻',
    description: 'Создание и изменение файлов в общем проекте'
  },
  longContext: {
    id: 'longContext',
    label: 'Большой контекст (128k+)',
    icon: '📚',
    description: 'Обработка крупных кодовых баз и документов'
  }
};

export const Capabilities = {
  activeToggles: {
    thinking: false,
    webSearch: false
  },

  // Возвращает объединенный набор возможностей всех включенных провайдеров
  getActiveUnion() {
    const union = new Set(['codeArtifacts']); // Базовая обёртка проектов Prism доступна всегда
    const providers = (Storage.state?.providers || []).filter(p => p.enabled !== false);

    for (const p of providers) {
      const caps = p.capabilities || {};
      for (const [key, enabled] of Object.entries(caps)) {
        if (enabled && CAPABILITY_DEFS[key]) {
          union.add(key);
        }
      }
    }
    return Array.from(union);
  },

  // Проверяет, поддерживает ли конкретный провайдер фичу нативно
  providerSupports(providerId, capId) {
    if (capId === 'codeArtifacts') return true;
    const prov = (Storage.state?.providers || []).find(p => p.id === providerId);
    return Boolean(prov?.capabilities?.[capId]);
  },

  // Находит модель-донора среди других подключенных провайдеров, если текущая модель не умеет capId
  findDonorModel(capId) {
    const providers = (Storage.state?.providers || []).filter(p => p.enabled !== false && p.capabilities?.[capId]);
    for (const prov of providers) {
      const model = (Storage.state?.models || []).find(m => m.providerId === prov.id);
      if (model) return { model, provider: prov };
    }
    return null;
  },

  toggleRuntimeFlag(capId) {
    if (!(capId in this.activeToggles)) return false;
    this.activeToggles[capId] = !this.activeToggles[capId];
    return this.activeToggles[capId];
  }
};
