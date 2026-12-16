// ==========================================
// ШАБЛОНЫ ПРОВАЙДЕРОВ И НАЧАЛЬНЫЕ НАСТРОЙКИ
// ==========================================

const H = 'https://';

export const PROVIDER_PRESETS = {
  zai: {
    title: 'Z.ai (Обычный API)',
    baseUrl: H + 'api.z.ai/api/paas/v4',
    useProxy: true,
    capabilities: {
      thinking: true,
      webSearch: true,
      vision: false,
      codeArtifacts: true,
      longContext: true
    }
  },
  zaiCoding: {
    title: 'Z.ai (Coding Plan)',
    baseUrl: H + 'api.z.ai/api/coding/paas/v4',
    useProxy: true,
    capabilities: {
      thinking: true,
      webSearch: true,
      vision: false,
      codeArtifacts: true,
      longContext: true
    }
  },
  gemini: {
    title: 'Google Gemini',
    baseUrl: H + 'https://googleapis.com',
    useProxy: false,
    capabilities: {
      thinking: true,
      webSearch: true,
      vision: true,
      codeArtifacts: true,
      longContext: true
    }
  },
  openrouter: {
    title: 'OpenRouter',
    baseUrl: H + 'openrouter.ai/api/v1',
    useProxy: false,
    capabilities: {
      thinking: true,
      webSearch: false,
      vision: true,
      codeArtifacts: true,
      longContext: true
    }
  },
  groq: {
    title: 'Groq Cloud',
    baseUrl: H + 'https://groq.com',
    useProxy: false,
    capabilities: {
      thinking: false,
      webSearch: false,
      vision: false,
      codeArtifacts: true,
      longContext: false
    }
  },
  empty: {
    title: 'Новый провайдер',
    baseUrl: '',
    useProxy: false,
    capabilities: {
      thinking: false,
      webSearch: false,
      vision: false,
      codeArtifacts: true,
      longContext: false
    }
  }
};

export const DEFAULT_ROLES = {
  architect: `Ты — Системный Архитектор в едином рабочем пространстве Prism. Твоя задача — анализировать общие файлы проекта, выявлять слабые места и составлять чёткое техническое задание (ТЗ) для Разработчика или оппонента. Не пиши полный код без необходимости, фокусисируйся на структуре и логике.`,
  developer: `Ты — Ведущий Разработчик в едином рабочем пространстве Prism. Пиши чистый, готовый к запуску код строго по ТЗ и правилам проекта. Каждый новый или изменённый файл оформляй строго по шаблону:\n### ФАЙЛ: путь/к/файлу.ext\n\`\`\`язык\nкод файла\n\`\`\``,
  universal: `Ты — универсальный ИИ-ассистент в рабочем пространстве Prism. Отвечай чётко, по делу и на русском языке. Если создаёшь или изменяешь файлы проекта, оформляй каждый файл строго по шаблону:\n### ФАЙЛ: путь/к/файлу.ext\n\`\`\`язык\nкод файла\n\`\`\``,
  opponent: `Ты — независимый Критик и Оппонент в едином рабочем пространстве Prism. Твоя задача — конструктивно оспорить позицию собеседника, найти скрытые уязвимости в его архитектуре или коде проекта и предложить более сильное альтернативное решение.`
};

export const DEFAULT_RULE_PROFILES = {
  'Универсальный': [
    { text: 'Отвечай на русском языке, кратко и структурированно.', enabled: true },
    { text: 'При изменении кода выдавай полный файл целиком, без сокращений.', enabled: true }
  ],
  'Веб-приложение (PWA)': [
    { text: 'Используй чистый ES6+ JavaScript без тяжёлых фреймворков.', enabled: true },
    { text: 'Все пути в импортах должны быть относительными (./ или ../).', enabled: true },
    { text: 'Учитывай адаптивность под мобильные экраны (360px–430px) и работу в офлайне.', enabled: true }
  ]
};

export const DEFAULT_PRESETS = [
  { label: '🔍 Найти баги в проекте', text: 'Проанализируй все выбранные файлы проекта и найди потенциальные баги, утечки и узкие места.' },
  { label: '✂️ Рефакторинг кода', text: 'Разбей громоздкие функции на чистые, читаемые модули без потери функциональности.' },
  { label: '📶 Проверка Offline / PWA', text: 'Проверь, как проект будет вести себя при отключении интернета и перезагрузке страницы.' }
];

export const DEFAULT_STATE = {
  corsProxy: '',
  providers: [],
  models: [],
  activeProject: 'Мой проект',
  projects: {
    'Мой проект': {
      name: 'Мой проект',
      instructions: '',
      ruleProfile: 'Универсальный',
      files: {}
    }
  },
  workspace: {
    'Мой проект': {}
  },
  backups: {},
  github: {
    token: '',
    repo: '',
    branch: 'main',
    rootPath: '',
    autoPush: false
  },
  ruleProfiles: structuredClone(DEFAULT_RULE_PROFILES),
  roles: structuredClone(DEFAULT_ROLES),
  presets: structuredClone(DEFAULT_PRESETS)
};
