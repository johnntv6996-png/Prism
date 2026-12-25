/**
 * @fileoverview Стартовые шаблоны и Demo Mode (ТЗ 3, 4).
 * @module presets/project-templates
 */

import { createWorkspaceSchema, createAgentSchema, createRoutingRuleSchema } from '../domain/schemas.js';
import { BUS_TYPE } from '../core/types.js';

export const PROJECT_TEMPLATES = Object.freeze([
  {
    id: 'demo-sandbox',
    title: 'Демо-песочница без ключа',
    name: 'Демо-песочница без ключа',
    description: 'Автономный режим с двумя агентами на встроенном Mock-провайдере. Работает сразу без настройки API.',
    recommendedMode: 'simple',
    badge: 'Без ключа'
  },
  {
    id: 'single-assistant',
    title: 'Один ассистент (Simple)',
    name: 'Один ассистент (Simple)',
    description: 'Классический минималистичный чат с одним универсальным ассистентом.',
    recommendedMode: 'simple',
    badge: 'Simple'
  },
  {
    id: 'pipeline-author-critic-editor',
    title: 'Цепочка: Автор → Критик → Редактор',
    name: 'Цепочка: Автор → Критик → Редактор',
    description: 'Многоступенчатый конвейер в Pro-режиме с автоматической передачей черновика на ревью и финальную правку.',
    recommendedMode: 'pro',
    badge: 'Pro Pipeline'
  },
  {
    id: 'blank-canvas',
    title: 'Пустой холст',
    name: 'Пустой холст',
    description: 'Чистая комната без агентов и правил для самостоятельной сборки в Patchbay.',
    recommendedMode: 'pro',
    badge: 'Custom'
  }
]);

export function applyProjectTemplate(arg1, arg2) {
  const isStoreFirst = arg1 && typeof arg1.get === 'function' && typeof arg1.set === 'function';
  const store = isStoreFirst ? arg1 : null;
  const templateId = isStoreFirst ? arg2 : arg1;
  const studioObj = store ? store.get('studio') : arg2;

  const tplMeta = PROJECT_TEMPLATES.find((t) => t.id === templateId) || PROJECT_TEMPLATES[0];
  const defaultProviderId = studioObj?.providers?.[0]?.id || 'mock';
  const defaultModelId = studioObj?.providers?.[0]?.defaultModel || 'mock-gpt-4o';

  let workspace;
  if (tplMeta.id === 'single-assistant') {
    workspace = createWorkspaceSchema({
      id: `room-single-${Date.now()}`,
      name: 'Один ассистент',
      topic: 'Универсальный помощник',
      agents: [
        createAgentSchema({
          id: 'assistant',
          name: 'Ассистент',
          providerId: defaultProviderId,
          modelId: defaultModelId,
          systemPrompt: 'Ты полезный и точный ИИ-ассистент.'
        })
      ],
      routingRules: []
    });
  } else if (tplMeta.id === 'pipeline-author-critic-editor') {
    workspace = createWorkspaceSchema({
      id: `room-pipeline-${Date.now()}`,
      name: 'Конвейер: Автор → Критик → Редактор',
      topic: 'Подготовка и редактура материала',
      limits: { maxAutoSteps: 10, maxSessionTokens: 100000, maxSessionCostUsd: 5, contextBudgetTokens: 8192 },
      agents: [
        createAgentSchema({
          id: 'author',
          name: 'Автор',
          providerId: defaultProviderId,
          modelId: defaultModelId,
          systemPrompt: 'Ты Автор. Подготовь структурированный черновик по задаче пользователя.'
        }),
        createAgentSchema({
          id: 'critic',
          name: 'Критик',
          providerId: defaultProviderId,
          modelId: defaultModelId,
          systemPrompt: 'Ты Критик. Проверь черновик Автора, найди слабые места и предложи улучшения.'
        }),
        createAgentSchema({
          id: 'editor',
          name: 'Редактор',
          providerId: defaultProviderId,
          modelId: defaultModelId,
          systemPrompt: 'Ты Редактор. Собери финальный чистый текст с учётом замечаний Критика.'
        })
      ],
      routingRules: [
        createRoutingRuleSchema({
          id: 'rule-author-to-critic',
          name: 'Автор → Критик',
          priority: 10,
          conditionType: 'keyword_regex',
          conditionValue: '.*',
          targetAgentIds: ['critic'],
          targetBus: BUS_TYPE.PUBLIC
        }),
        createRoutingRuleSchema({
          id: 'rule-critic-to-editor',
          name: 'Критик → Редактор',
          priority: 20,
          conditionType: 'step_number',
          conditionValue: '2',
          targetAgentIds: ['editor'],
          targetBus: BUS_TYPE.PUBLIC
        }),
        createRoutingRuleSchema({
          id: 'rule-manual-review',
          name: 'Ручной перезапуск критика',
          priority: 30,
          conditionType: 'manual',
          conditionValue: '',
          targetAgentIds: ['critic'],
          targetBus: BUS_TYPE.INTERNAL
        })
      ]
    });
  } else if (tplMeta.id === 'blank-canvas') {
    workspace = createWorkspaceSchema({
      id: `room-blank-${Date.now()}`,
      name: 'Пустой холст',
      topic: 'Новая студия',
      limits: { maxAutoSteps: 12, maxSessionTokens: 100000, maxSessionCostUsd: 5, contextBudgetTokens: 8192 },
      agents: [],
      routingRules: []
    });
  } else {
    workspace = createWorkspaceSchema({
      id: `room-demo-${Date.now()}`,
      name: 'Демо-песочница PRISM',
      topic: 'Знакомство с мультиагентной средой',
      agents: [
        createAgentSchema({
          id: 'architect',
          name: 'Архитектор',
          providerId: 'mock',
          modelId: 'mock-gpt-4o',
          systemPrompt: 'Ты Архитектор решений. Предлагай чёткий план и передавай слово @critic.'
        }),
        createAgentSchema({
          id: 'critic',
          name: 'Ревьюер',
          providerId: 'mock',
          modelId: 'mock-reasoning-r1',
          systemPrompt: 'Ты Ревьюер. Проверяй план Архитектора на риски и дополняй его.'
        })
      ],
      routingRules: [
        createRoutingRuleSchema({
          id: 'rule-demo-mention',
          name: 'Передача Ревьюеру',
          priority: 10,
          conditionType: 'mention',
          conditionValue: 'critic',
          targetAgentIds: ['critic'],
          targetBus: BUS_TYPE.PUBLIC
        })
      ]
    });
  }

  if (store) {
    store.set('workspace', workspace);
    const st = store.get('studio') || {};
    store.set('studio', { ...st, mode: tplMeta.recommendedMode, activeRoomId: workspace.id });
  }

  return { template: tplMeta, workspace };
}
