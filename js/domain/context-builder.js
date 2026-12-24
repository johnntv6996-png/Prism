/**
 * @fileoverview Компилятор многослойных системных инструкций (Prompt Rack — ТЗ 6)
 * с поддержкой системных и пользовательских переменных ({{user_input}}, {{last_agent_output}}, {{room_topic}}, {{date}}).
 * Чистый слой Domain — не зависит от DOM.
 * @module domain/prompt-compiler
 */

const DOUBLE_NL = String.fromCharCode(10) + String.fromCharCode(10);

export function interpolateVariables(template, variables = {}) {
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, key) => {
    if (Object.prototype.hasOwnProperty.call(variables, key) && variables[key] !== undefined && variables[key] !== null) {
      return String(variables[key]);
    }
    return full;
  });
}

export function estimateTokenCount(text) {
  const str = String(text ?? '');
  if (!str) return 0;
  return Math.ceil(str.length / 3.4);
}

export function compileAgentSystemPrompt(options) {
  const {
    agent,
    workspace = {},
    userInput = '',
    lastAgentOutput = '',
    mode = 'pro'
  } = options || {};

  if (!agent) return '';

  const todayIso = new Date().toISOString().slice(0, 10);
  const vars = {
    ...(workspace.variables || {}),
    user_input: userInput,
    last_agent_output: lastAgentOutput,
    room_topic: workspace.topic || workspace.name || '',
    date: todayIso
  };

  if (mode === 'simple') {
    return interpolateVariables(agent.systemPrompt || '', vars).trim();
  }

  const layers = Array.isArray(agent.promptLayers) ? agent.promptLayers : [];
  if (layers.length === 0) {
    return interpolateVariables(agent.systemPrompt || '', vars).trim();
  }

  const compiledBlocks = [];
  for (const layer of layers) {
    if (!layer || layer.enabled === false) continue;
    const rawContent = String(layer.content || '').trim();
    if (!rawContent) continue;
    compiledBlocks.push(interpolateVariables(rawContent, vars));
  }

  return compiledBlocks.join(DOUBLE_NL).trim();
}

export const compilePromptLayers = compileAgentSystemPrompt;
