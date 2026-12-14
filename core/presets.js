// ==========================================
// ПРЕСЕТЫ И ДЕФОЛТНЫЕ НАСТРОЙКИ
// ==========================================

export const PROVIDER_PRESETS = {
  empty: {
    title: 'Новый провайдер',
    baseUrl: '',
    apiKeys: [],
    enabled: true,
    useProxy: false,
    customHeaders: ''
  },
  zai: {
    title: 'Z.ai (GLM)',
    baseUrl: atob('aHR0cHM6Ly9hcGkuei5haS9hcGkvcGFhcy92NA=='),
    apiKeys: [],
    enabled: true,
    useProxy: true,
    customHeaders: ''
  },
  gemini: {
    title: 'Google Gemini',
    baseUrl: atob('aHR0cHM6Ly9nZW5lcmF0aXZlbGFuZ3VhZ2UuZ29vZ2xlYXBpcy5jb20vdjFiZXRhL29wZW5haQ=='),
    apiKeys: [],
    enabled: true,
    useProxy: false,
    customHeaders: ''
  },
  openrouter: {
    title: 'OpenRouter',
    baseUrl: atob('aHR0cHM6Ly9vcGVucm91dGVyLmFpL2FwaS92MQ=='),
    apiKeys: [],
    enabled: true,
    useProxy: false,
    customHeaders: ''
  },
  groq: {
    title: 'Groq Cloud',
    baseUrl: atob('aHR0cHM6Ly9hcGkuZ3JvcS5jb20vb3BlbmFpL3Yx'),
    apiKeys: [],
    enabled: true,
    useProxy: false,
    customHeaders: ''
  }
};

export const DEFAULT_STATE = {
  activeProject: 'default_app',
  corsProxy: '',
  github: { token: '', repo: '', branch: 'main', rootPath: '', autoPush: false },
  providers: [{ id: 'prov_1', ...structuredClone(PROVIDER_PRESETS.zai) }],
  models: [],
  modelSettings: {},
  roles: {
    architect: 'Ты — ведущий архитектор ПО. Проектируй решение строго под запрос пользователя, ставь четкие ТЗ разработчику и проверяй его код на баги. Не выдумывай лишних файлов. Сам код не пиши — только ТЗ с точными путями файлов.',
    developer: 'Ты — опытный разработчик. Строго выполняй ТЗ архитектора и пиши полный рабочий код без заглушек. ОБЯЗАТЕЛЬНО оформляй каждый файл строго так:\n### ФАЙЛ: путь/имя_файла.расширение\n```язык\nкод файла\n```',
    universal: 'Ты — универсальный ИИ-помощник и разработчик. Отвечай четко по делу. Если создаешь или меняешь файлы, оформляй каждый так:\n### ФАЙЛ: путь/имя_файла.расширение\n```язык\nкод файла\n```'
  },
  ruleProfiles: {
    'Универсальный': [
      { text: 'Строго выполняй текущую задачу. Не создавай лишние файлы, о которых не просили.', enabled: true },
      { text: 'Если файл кода превышает 300 строк, разбивай его на логические модули.', enabled: true }
    ]
  },
  presets: [
    { label: '🔍 Найти баги', text: 'Проверь отмеченные файлы проекта на ошибки, утечки и логические баги.' },
    { label: '✂️ Разбить <300 строк', text: 'Разбей длинный код на логические модули, чтобы каждый файл был не длиннее 300 строк.' },
    { label: '📶 Проверка Offline', text: 'Проверь корректность работы при отсутствии интернета.' }
  ],
  projects: { default_app: { ruleProfile: 'Универсальный', files: {} } },
  workspace: { default_app: {} },
  backups: {}
};