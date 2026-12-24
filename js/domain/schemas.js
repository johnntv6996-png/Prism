/**
 * @fileoverview Схемы валидации и контракты чистого слоя Domain без зависимости от DOM (ТЗ 6, 13).
 * @module domain/schemas
 */

import { BUS_TYPE } from '../core/types.js';

/**
 * Создаёт нормализованную сущность комнаты (Workspace / Room).
 * @param {Partial<Object>} raw
 */
export function createWorkspaceSchema(raw = {}) {
  return {
    id: String(raw.id || `room-${Date.now()}`),
    name: String(raw.name || 'Новая комната'),
    ephemeral: Boolean(raw.ephemeral),
    errorPolicy: raw.errorPolicy === 'continue' ? 'continue' : 'halt',
    maxAutoSteps: Math.max(1, Math.min(100, Number(raw.maxAutoSteps) || 12)),
    breakpoints: Boolean(raw.breakpoints),
    variables: typeof raw.variables === 'object' && raw.variables !== null ? { ...raw.variables } : {},
    agents: Array.isArray(raw.agents) ? raw.agents.map(createAgentSchema) : [],
    routingRules: Array.isArray(raw.routingRules) ? raw.routingRules.map(createRoutingRuleSchema) : [],
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    assets: Array.isArray(raw.assets) ? raw.assets : [],
    checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints : [],
    memoryBank: typeof raw.memoryBank === 'object' && raw.memoryBank !== null ? { ...raw.memoryBank } : {},
    ttlPins: Array.isArray(raw.ttlPins) ? raw.ttlPins : []
  };
}

/**
 * Создаёт нормализованную конфигурацию ИИ-агента (Simple + Pro Prompt Rack).
 * @param {Partial<Object>} raw
 */
export function createAgentSchema(raw = {}) {
  return {
    id: String(raw.id || `agent-${Math.random().toString(36).slice(2, 8)}`),
    name: String(raw.name || 'Ассистент'),
    role: String(raw.role || 'assistant'),
    providerId: String(raw.providerId || 'mock-provider'),
    modelId: String(raw.modelId || 'mock-gpt-4o'),
    fallbackProviderId: raw.fallbackProviderId ? String(raw.fallbackProviderId) : null,
    fallbackModelId: raw.fallbackModelId ? String(raw.fallbackModelId) : null,
    simplePrompt: String(raw.simplePrompt || 'Ты полезный ИИ-ассистент.'),
    promptRack: Array.isArray(raw.promptRack)
      ? raw.promptRack.map((layer, idx) => ({
          id: String(layer.id || `layer-${idx}`),
          type: String(layer.type || 'persona'),
          title: String(layer.title || 'Слой инструкции'),
          content: String(layer.content || ''),
          enabled: layer.enabled !== false
        }))
      : [
          {
            id: 'layer-persona',
            type: 'persona',
            title: 'Персона',
            content: String(raw.simplePrompt || 'Ты полезный ИИ-ассистент.'),
            enabled: true
          }
        ],
    promptRevisions: Array.isArray(raw.promptRevisions) ? raw.promptRevisions.slice(-10) : [],
    historyFilter: {
      mode: ['all', 'user_and_selected', 'last_step'].includes(raw.historyFilter?.mode)
        ? raw.historyFilter.mode
        : 'all',
      allowedSenderIds: Array.isArray(raw.historyFilter?.allowedSenderIds)
        ? [...raw.historyFilter.allowedSenderIds]
        : []
    },
    outputContract: {
      format: ['text', 'json', 'code', 'verdict'].includes(raw.outputContract?.format)
        ? raw.outputContract.format
        : 'text',
      autoRepair: Boolean(raw.outputContract?.autoRepair),
      verdictPattern: raw.outputContract?.verdictPattern ? String(raw.outputContract.verdictPattern) : ''
    },
    params: {
      temperature: Number.isFinite(raw.params?.temperature) ? Number(raw.params.temperature) : 0.7,
      maxTokens: Number.isFinite(raw.params?.maxTokens) ? Number(raw.params.maxTokens) : 2048,
      reasoning: raw.params?.reasoning || 'none'
    }
  };
}

/**
 * Создаёт правило универсальной матрицы маршрутизации (ТЗ 6).
 * @param {Partial<Object>} raw
 */
export function createRoutingRuleSchema(raw = {}) {
  return {
    id: String(raw.id || `rule-${Math.random().toString(36).slice(2, 8)}`),
    name: String(raw.name || 'Правило маршрутизации'),
    enabled: raw.enabled !== false,
    priority: Number.isFinite(raw.priority) ? Number(raw.priority) : 100,
    conditionType: [
      'mention',
      'all',
      'keyword_regex',
      'json_field',
      'step_number',
      'barrier',
      'manual'
    ].includes(raw.conditionType)
      ? raw.conditionType
      : 'mention',
    conditionValue: raw.conditionValue ?? '',
    sourceAgentIds: Array.isArray(raw.sourceAgentIds) ? [...raw.sourceAgentIds] : [],
    targetAgentIds: Array.isArray(raw.targetAgentIds) ? [...raw.targetAgentIds] : [],
    targetBus: Object.values(BUS_TYPE).includes(raw.targetBus) ? raw.targetBus : BUS_TYPE.PUBLIC,
    barrierWaitForIds: Array.isArray(raw.barrierWaitForIds) ? [...raw.barrierWaitForIds] : []
  };
}

/**
 * Проверяет ответ агента на соответствие выходному контракту (ТЗ 6).
 * @param {string} content
 * @param {{ format: string, verdictPattern?: string }} contract
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateAgentOutputContract(content, contract = { format: 'text' }) {
  const text = String(content || '').trim();
  if (!text) {
    return { valid: false, reason: 'Пустой ответ модели.' };
  }

  if (contract.format === 'json') {
    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      JSON.parse(cleaned);
      return { valid: true };
    } catch (err) {
      return { valid: false, reason: `Некорректный JSON: ${err.message}` };
    }
  }

  if (contract.format === 'code') {
    if (!/```[\s\S]+?```/.test(text)) {
      return { valid: false, reason: 'Ответ не содержит оформленного блока кода (```).' };
    }
    return { valid: true };
  }

  if (contract.format === 'verdict' && contract.verdictPattern) {
    const regex = new RegExp(contract.verdictPattern, 'i');
    if (!regex.test(text)) {
      return { valid: false, reason: `Не найден обязательный маркер вердикта (${contract.verdictPattern}).` };
    }
  }

  return { valid: true };
}
