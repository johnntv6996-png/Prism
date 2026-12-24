/**
 * @fileoverview Схемы данных PRISM v1.0 (ТЗ 3, 5, 6, 8, 10) и валидаторы выходных контрактов.
 * Чистый слой Domain — не зависит от DOM.
 * @module domain/schemas
 */

import { BUS_TYPE } from '../core/types.js';

export function createStudioSchema(overrides = {}) {
  return {
    schemaVersion: 1,
    mode: overrides.mode === 'pro' ? 'pro' : 'simple',
    theme: overrides.theme || 'dark-studio',
    density: overrides.density || 'comfortable',
    activeRoomId: overrides.activeRoomId || 'default-room',
    providers: Array.isArray(overrides.providers) ? overrides.providers : [],
    egressAllowlist: Array.isArray(overrides.egressAllowlist) ? overrides.egressAllowlist : [],
    workerPresets: Array.isArray(overrides.workerPresets) ? overrides.workerPresets : [],
    lastBackupAt: overrides.lastBackupAt ?? null,
    backupReminderHours: Number(overrides.backupReminderHours ?? 24)
  };
}

export function createAgentSchema(overrides = {}) {
  const id = String(overrides.id || `agent-${Date.now().toString(36)}`).trim();
  return {
    id,
    name: String(overrides.name || 'Ассистент').trim(),
    roleDescription: String(overrides.roleDescription || '').trim(),
    providerId: overrides.providerId || 'mock-provider',
    modelId: overrides.modelId || 'mock-gpt-4o',
    fallbackProviderId: overrides.fallbackProviderId || null,
    fallbackModelId: overrides.fallbackModelId || null,
    systemPrompt: String(overrides.systemPrompt || 'Ты полезный ИИ-ассистент.').trim(),
    promptLayers: Array.isArray(overrides.promptLayers)
      ? overrides.promptLayers
      : [
          { id: 'layer-persona', title: 'Персона', content: overrides.systemPrompt || 'Ты полезный ИИ-ассистент.', enabled: true },
          { id: 'layer-rules', title: 'Правила среды', content: '', enabled: true },
          { id: 'layer-format', title: 'Выходной формат', content: '', enabled: true }
        ],
    promptRevisions: Array.isArray(overrides.promptRevisions) ? overrides.promptRevisions : [],
    params: {
      temperature: Number(overrides.params?.temperature ?? 0.7),
      maxTokens: Number(overrides.params?.maxTokens ?? 2048),
      reasoning: overrides.params?.reasoning ?? 'none'
    },
    historyVisibility: {
      mode: overrides.historyVisibility?.mode || 'all',
      allowedSenderIds: Array.isArray(overrides.historyVisibility?.allowedSenderIds)
        ? overrides.historyVisibility.allowedSenderIds
        : []
    },
    outputContract: {
      type: overrides.outputContract?.type || 'text',
      jsonSchema: overrides.outputContract?.jsonSchema || null,
      verdictTokens: Array.isArray(overrides.outputContract?.verdictTokens)
        ? overrides.outputContract.verdictTokens
        : ['PASS', 'FAIL'],
      autoRepair: Boolean(overrides.outputContract?.autoRepair ?? true)
    },
    preHookCode: String(overrides.preHookCode || ''),
    postHookCode: String(overrides.postHookCode || '')
  };
}

export function createRoutingRuleSchema(overrides = {}) {
  return {
    id: String(overrides.id || `rule-${Date.now().toString(36)}`),
    name: String(overrides.name || 'Правило маршрутизации'),
    enabled: Boolean(overrides.enabled ?? true),
    priority: Number(overrides.priority ?? 100),
    conditionType: overrides.conditionType || 'mention',
    conditionValue: overrides.conditionValue ?? '',
    targetAgentIds: Array.isArray(overrides.targetAgentIds) ? overrides.targetAgentIds : [],
    targetBus: overrides.targetBus || BUS_TYPE.PUBLIC
  };
}

export function createWorkspaceSchema(overrides = {}) {
  return {
    id: String(overrides.id || `room-${Date.now().toString(36)}`),
    name: String(overrides.name || 'Новая комната'),
    topic: String(overrides.topic || 'Общая рабочая сессия'),
    ephemeral: Boolean(overrides.ephemeral ?? false),
    archived: Boolean(overrides.archived ?? false),
    agents: Array.isArray(overrides.agents) ? overrides.agents.map(createAgentSchema) : [],
    routingRules: Array.isArray(overrides.routingRules)
      ? overrides.routingRules.map(createRoutingRuleSchema)
      : [],
    messages: Array.isArray(overrides.messages) ? overrides.messages : [],
    assets: Array.isArray(overrides.assets) ? overrides.assets : [],
    memoryBank:
      overrides.memoryBank && typeof overrides.memoryBank === 'object' ? { ...overrides.memoryBank } : {},
    ttlPins: Array.isArray(overrides.ttlPins) ? overrides.ttlPins : [],
    variables:
      overrides.variables && typeof overrides.variables === 'object' ? { ...overrides.variables } : {},
    limits: {
      maxAutoSteps: Number(overrides.limits?.maxAutoSteps ?? 8),
      maxSessionTokens: Number(overrides.limits?.maxSessionTokens ?? 100000),
      maxSessionCostUsd: Number(overrides.limits?.maxSessionCostUsd ?? 5.0),
      stagnationWindow: Number(overrides.limits?.stagnationWindow ?? 3),
      contextBudgetTokens: Number(overrides.limits?.contextBudgetTokens ?? 8192),
      errorPolicy: overrides.limits?.errorPolicy === 'continue' ? 'continue' : 'halt'
    },
    createdAt: Number(overrides.createdAt || Date.now()),
    updatedAt: Number(overrides.updatedAt || Date.now())
  };
}

export function validateAgentOutputContract(text, contract) {
  if (!contract || !contract.type || contract.type === 'text') {
    return { valid: true };
  }

  const trimmed = String(text ?? '').trim();

  if (contract.type === 'json') {
    try {
      const cleaned = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
      const parsed = JSON.parse(cleaned);
      if (contract.jsonSchema && Array.isArray(contract.jsonSchema.required)) {
        for (const reqKey of contract.jsonSchema.required) {
          if (parsed === null || typeof parsed !== 'object' || !(reqKey in parsed)) {
            return { valid: false, reason: `Отсутствует обязательное JSON-поле "${reqKey}".` };
          }
        }
      }
      return { valid: true };
    } catch (err) {
      return { valid: false, reason: `Некорректный JSON: ${err.message}` };
    }
  }

  if (contract.type === 'code') {
    if (!/```[\s\S]+```/.test(trimmed)) {
      return { valid: false, reason: 'Ожидался блок кода в тройных обратных кавычках (```).' };
    }
    return { valid: true };
  }

  if (contract.type === 'verdict') {
    const tokens = Array.isArray(contract.verdictTokens) ? contract.verdictTokens : ['PASS', 'FAIL'];
    const found = tokens.some((tok) => new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(trimmed));
    if (!found) {
      return {
        valid: false,
        reason: `В ответе не найден ни один ожидаемый маркер вердикта (${tokens.join(', ')}).`
      };
    }
    return { valid: true };
  }

  return { valid: true };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
