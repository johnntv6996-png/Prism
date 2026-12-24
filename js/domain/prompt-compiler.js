/**
 * @fileoverview Сборщик модульного Prompt Rack и подстановка динамических переменных (ТЗ 6).
 * @module domain/prompt-compiler
 */

/**
 * Компилирует итоговую системную инструкцию агента из слоёв Prompt Rack и переменных комнаты.
 * @param {{
 *   agent: Object,
 *   mode?: 'simple'|'pro',
 *   contextVars?: Record<string, string>,
 *   disabledLayerIds?: string[]
 * }} params
 * @returns {{ compiledPrompt: string, layers: Array<{ id: string, title: string, text: string, tokens: number }> }}
 */
export function compileAgentPrompt(params) {
  const { agent, mode = 'simple', contextVars = {}, disabledLayerIds = [] } = params;
  const disabledSet = new Set(disabledLayerIds);

  const vars = {
    user_input: '',
    last_agent_output: '',
    room_topic: '',
    date: new Date().toISOString().slice(0, 10),
    ...contextVars
  };

  const rawLayers =
    mode === 'simple'
      ? [
          {
            id: 'simple-system',
            title: 'Системная инструкция',
            content: agent.simplePrompt || '',
            enabled: true
          }
        ]
      : Array.isArray(agent.promptRack)
      ? agent.promptRack
      : [];

  const compiledLayers = [];

  for (const layer of rawLayers) {
    if (layer.enabled === false || disabledSet.has(layer.id)) continue;
    const interpolated = interpolateVariables(layer.content || '', vars).trim();
    if (!interpolated) continue;

    compiledLayers.push({
      id: layer.id,
      title: layer.title || layer.type || 'Слой',
      text: interpolated,
      tokens: estimateTokenCount(interpolated)
    });
  }

  const compiledPrompt = compiledLayers.map((l) => l.text).join('\n\n');
  return { compiledPrompt, layers: compiledLayers };
}

/**
 * Подставляет переменные вида {{variable_name}} без падения при неизвестных ключах.
 * @param {string} template
 * @param {Record<string, any>} variables
 * @returns {string}
 */
export function interpolateVariables(template, variables) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(variables, key) && variables[key] != null) {
      return String(variables[key]);
    }
    return match;
  });
}

/**
 * Быстрая детерминированная оценка количества токенов (для подсчёта до отправки и X-Ray).
 * @param {string} text
 * @returns {number}
 */
export function estimateTokenCount(text) {
  const str = String(text || '');
  if (!str) return 0;
  // Учитываем смешанный текст (кириллица + латиница/код): ~3.4 символа на токен
  return Math.ceil(str.length / 3.4);
}
