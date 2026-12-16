// ==========================================
// СОСТОЯНИЕ ПРИЛОЖЕНИЯ И СЕССИИ (ТЗ 2.1)
// ==========================================

import { EventBus } from './event-bus.js';

export const DEFAULT_PROMPTS = [
  {
    id: 'role_architect',
    name: 'Системный Архитектор',
    category: 'Разработка',
    corePrompt: 'Ты — Системный Архитектор. Проектируй надёжную, масштабируемую архитектуру, выявляй узкие места, предлагай чёткую структуру модулей и контракты взаимодействия.',
    formatRules: 'Отвечай структурированно: 1) Анализ задачи, 2) Архитектурное решение, 3) Риски и рекомендации.'
  },
  {
    id: 'role_developer',
    name: 'Ведущий Разработчик',
    category: 'Разработка',
    corePrompt: 'Ты — Ведущий Fullstack-разработчик. Пиши чистый, лаконичный, готовый к продакшену код без заглушек и пропусков.',
    formatRules: 'Каждый файл оформляй отдельным блоком кода с указанием пути/имени файла в заголовке.'
  },
  {
    id: 'role_critic',
    name: 'Независимый Критик',
    category: 'Критика',
    corePrompt: 'Ты — въедливый ревьюер и критик. Ищи логические ошибки, уязвимости, лишнюю сложность и слабые места в аргументах других участников.',
    formatRules: 'Указывай конкретные недочёты списком и сразу предлагай конструктивное исправление.'
  },
  {
    id: 'role_judge',
    name: 'Судья Консилиума',
    category: 'Анализ',
    corePrompt: 'Ты — Судья дискуссии. Отслеживай прогресс обсуждения между участниками, пресекай зацикливание и синтезируй итоговое взвешенное решение.',
    formatRules: 'Если консенсус достигнут или дискуссия зашла в тупик — подведи краткий итог и обязательно заверши ответ тегом [CONSENSUS_REACHED].'
  }
];

export function createInitialData() {
  return {
    providers: [],
    models: [],
    prompts: structuredClone(DEFAULT_PROMPTS),
    agents: [],
    room: {
      title: 'Общая комната',
      smartPin: '',
      judgeId: 'user', // 'user' или id агента
      maxAutoSteps: 6,
      contextWindow: 20,
      participants: [], // [{ agentId, status: 'active' | 'mention' | 'muted' | 'error' }]
      messages: [],
      checkpoints: [],
      privateChats: {} // { [agentId]: { open: boolean, messages: [] } }
    }
  };
}

export const AppState = {
  data: createInitialData(),

  // Эфемерное состояние текущей сессии (не пишется в JSON бэкапа)
  session: {
    activeTab: 'room', // 'room' или agentId для ЛС
    speakingAgentId: null,
    cooldownTimers: {}, // { [agentId]: endTimestamp }
    roundPaused: false,
    pauseReason: '',
    pendingFiles: [], // [{ name, ext, content, size }]
    isGenerating: false
  },

  setData(newData) {
    const base = createInitialData();
    this.data = {
      ...base,
      ...newData,
      room: {
        ...base.room,
        ...(newData.room || {})
      }
    };
    EventBus.emit('state:loaded', this.data);
  },

  setActiveTab(tabId) {
    this.session.activeTab = tabId;
    EventBus.emit('ui:tab-changed', tabId);
  },

  setSpeaking(agentId) {
    this.session.speakingAgentId = agentId;
    EventBus.emit('room:speaking-changed', agentId);
  },

  setPause(paused, reason = '') {
    this.session.roundPaused = paused;
    this.session.pauseReason = reason;
    EventBus.emit('room:pause-changed', { paused, reason });
  }
};
