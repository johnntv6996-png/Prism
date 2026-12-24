/**
 * @fileoverview Нормализатор параметров и конструктор JSON-запросов (Request & Parameter Mapper — ТЗ 7).
 * Преобразует единые ползунки (temperature, maxTokens, reasoning) в специфичные поля конкретных API.
 * @module adapters/parameter-mapper
 */

/**
 * Карта сопоставления параметров для встроенных и пользовательских протоколов.
 */
export const DEFAULT_PARAMETER_MAPS = Object.freeze({
  'openai-compatible': {
    temperatureField: 'temperature',
    maxTokensField: 'max_tokens',
    reasoningMapper: (level) => {
      if (!level || level === 'none') return {};
      return { reasoning_effort: level }; // 'low' | 'medium' | 'high'
    }
  },
  'openai-reasoning': {
    temperatureField: null, // o1/o3/gpt-5 reasoning модели часто не принимают temperature
    maxTokensField: 'max_completion_tokens',
    reasoningMapper: (level) => {
      if (!level || level === 'none') return {};
      return { reasoning_effort: level };
    }
  },
  'gemini-native': {
    temperatureField: 'generationConfig.temperature',
    maxTokensField: 'generationConfig.maxOutputTokens',
    reasoningMapper: (level) => {
      const budgets = { low: 1024, medium: 8192, high: 24576 };
      const budget = budgets[level];
      if (!budget) return {};
      return {
        generationConfig: {
          thinkingConfig: { thinkingBudget: budget }
        }
      };
    }
  },
  'anthropic-messages': {
    temperatureField: 'temperature',
    maxTokensField: 'max_tokens',
    reasoningMapper: (level) => {
      const budgets = { low: 1024, medium: 4096, high: 16384 };
      const budget = budgets[level];
      if (!budget) return {};
      return {
        thinking: { type: 'enabled', budget_tokens: budget }
      };
    }
  },
  'custom-rest': {
    temperatureField: 'temperature',
    maxTokensField: 'max_tokens',
    reasoningMapper: () => ({})
  }
});

/**
 * Устанавливает значение в объекте по пути через точку (например, 'generationConfig.temperature').
 * @param {Record<string, any>} target
 * @param {string} path
 * @param {any} value
 */
export function setNestedValue(target, path, value) {
  if (!path || value === undefined) return;
  const parts = path.split('.');
  const last = parts.pop();
  let cursor = target;
  for (const part of parts) {
    if (!cursor[part] || typeof cursor[part] !== 'object') {
      cursor[part] = {};
    }
    cursor = cursor[part];
  }
  cursor[last] = value;
}

/**
 * Глубокое слияние объектов параметров.
 * @param {Record<string, any>} base
 * @param {Record<string, any>} extra
 */
export function deepMergeParams(base, extra) {
  const result = { ...base };
  for (const [key, val] of Object.entries(extra || {})) {
    if (val && typeof val === 'object' && !Array.isArray(val) && typeof result[key] === 'object') {
      result[key] = deepMergeParams(result[key], val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

/**
 * Нормализует параметры агента под конкретный протокол провайдера.
 * @param {{
 *   protocol: string,
 *   params?: { temperature?: number, maxTokens?: number, reasoning?: string },
 *   customMapping?: { temperatureField?: string|null, maxTokensField?: string|null, extraBody?: Record<string, any> }
 * }} options
 * @returns {Record<string, any>}
 */
export function mapModelParameters(options) {
  const { protocol = 'openai-compatible', params = {}, customMapping = null } = options;
  const spec = DEFAULT_PARAMETER_MAPS[protocol] || DEFAULT_PARAMETER_MAPS['openai-compatible'];

  const tempField =
    customMapping && 'temperatureField' in customMapping
      ? customMapping.temperatureField
      : spec.temperatureField;

  const maxTokensField =
    customMapping && 'maxTokensField' in customMapping
      ? customMapping.maxTokensField
      : spec.maxTokensField;

  let payload = {};

  if (tempField && Number.isFinite(params.temperature)) {
    setNestedValue(payload, tempField, Number(params.temperature));
  }

  if (maxTokensField && Number.isFinite(params.maxTokens)) {
    setNestedValue(payload, maxTokensField, Math.max(1, Math.floor(Number(params.maxTokens))));
  }

  if (typeof spec.reasoningMapper === 'function' && params.reasoning) {
    payload = deepMergeParams(payload, spec.reasoningMapper(params.reasoning));
  }

  if (customMapping?.extraBody && typeof customMapping.extraBody === 'object') {
    payload = deepMergeParams(payload, customMapping.extraBody);
  }

  return payload;
}
