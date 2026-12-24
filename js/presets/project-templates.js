/**
 * @fileoverview Шаблоны старта и Demo Mode (Project Templates — ТЗ 3, 4).
 * Обеспечивает мгновенный старт за 1 минуту на GitHub Pages без API-ключа или с готовыми мультиагентными цепочками.
 * @module presets/project-templates
 */

import { BUS_TYPE, USER_ID } from '../core/types.js';
import { createWorkspaceSchema } from '../domain/schemas.js';

/**
 * Список встроенных пресетов старта (ТЗ 3).
 */
export const PROJECT_TEMPLATES = Object.freeze([
  {
    id: 'demo-sandbox',
    title: 'Демо-песочница без ключа',
    description: 'Автономный режим с двумя агентами на встроенном Mock-провайдере. Работает сразу без настройки API.',
    recommendedMode: 'simple',
    badge: 'Без ключа',
    build() {
      return {
        mode: 'simple',
        providers: [
          {
            id: 'mock-provider',
            name: 'PRISM Mock Simulator',
            protocol: 'mock',
            baseUrl: '',
            models: ['mock-gpt-4o', 'mock-reasoning-r1']
          }
        ],
        workspace: createWorkspaceSchema({
          id: `room-demo-${Date.now()}`,
          name: 'Демо-песочница PRISM',
          maxAutoSteps: 8,
          agents: [
            {
              id: 'architect',
              name: 'Архитектор',
              role: 'architect',
              providerId: 'mock-provider',
              modelId: 'mock-gpt-4o',
              simplePrompt: 'Ты системный архитектор. Предлагай чёткие пошаговые решения и передавай задачу @critic на проверку.',
              promptRack: [
                {
                  id: 'l-persona',
                  type: 'persona',
                  title: 'Персона',
                  content: 'Ты системный архитектор. Проектируй модульные и надёжные решения.',
                  enabled: true
                },
                {
                  id: 'l-rules',
                  type: 'rules',
                  title: 'Правила взаимодействия',
                  content: 'После ответа кратко попроси @critic проверить слабые места решения.',
                  enabled: true
                }
              ]
            },
            {
              id: 'critic',
              name: 'Критик',
              role: 'critic',
              providerId: 'mock-provider',
              modelId: 'mock-reasoning-r1',
              simplePrompt: 'Ты технический ревьюер. Находи риски, узкие места и давай конкретные рекомендации по улучшению.',
              promptRack: [
                {
                  id: 'l-persona',
                  type: 'persona',
                  title: 'Персона',
                  content: 'Ты строгий технический ревьюер. Проверяй безопасность, граничные случаи и производительность.',
                  enabled: true
                }
              ]
            }
          ],
          routingRules: [
            {
              id: 'rule-demo-mention',
              name: 'Передача по @mention между агентами',
              enabled: true,
              priority: 10,
              conditionType: 'mention',
              conditionValue: '',
              targetBus: BUS_TYPE.PUBLIC
            }
          ],
          messages: [
            {
              id: 'msg-welcome-demo',
              senderId: 'architect',
              senderName: 'Архитектор',
              bus: BUS_TYPE.PUBLIC,
              text: 'Добро пожаловать в PRISM Demo Mode! Напишите любую задачу внизу (или обратитесь к @critic / @all), чтобы увидеть работу очереди в реальном времени.',
              createdAt: Date.now()
            }
          ]
        })
      };
    }
  },
  {
    id: 'single-assistant',
    title: 'Один ассистент (Simple)',
    description: 'Минималистичный чат с одним универсальным помощником. Подходит для быстрого подключения своего API-ключа.',
    recommendedMode: 'simple',
    badge: 'Simple Mode',
    build() {
      return {
        mode: 'simple',
        providers: [
          {
            id: 'mock-provider',
            name: 'PRISM Mock Simulator',
            protocol: 'mock',
            baseUrl: '',
            models: ['mock-gpt-4o']
          }
        ],
        workspace: createWorkspaceSchema({
          id: `room-simple-${Date.now()}`,
          name: 'Личный ассистент',
          maxAutoSteps: 4,
          agents: [
            {
              id: 'assistant',
              name: 'Ассистент',
              role: 'assistant',
              providerId: 'mock-provider',
              modelId: 'mock-gpt-4o',
              simplePrompt: 'Ты точный, лаконичный и дружелюбный ИИ-ассистент. Отвечай по существу.'
            }
          ],
          routingRules: [],
          messages: []
        })
      };
    }
  },
  {
    id: 'pipeline-author-critic-editor',
    title: 'Цепочка: Автор → Критик → Редактор',
    description: 'Готовый конвейер из трёх агентов в Pro-режиме с детерминированной матрицей маршрутизации без циклов.',
    recommendedMode: 'pro',
    badge: 'Pro Pipeline',
    build() {
      return {
        mode: 'pro',
        providers: [
          {
            id: 'mock-provider',
            name: 'PRISM Mock Simulator',
            protocol: 'mock',
            baseUrl: '',
            models: ['mock-gpt-4o', 'mock-reasoning-r1']
          }
        ],
        workspace: createWorkspaceSchema({
          id: `room-pipeline-${Date.now()}`,
          name: 'Конвейер: Автор → Критик → Редактор',
          maxAutoSteps: 10,
          agents: [
            {
              id: 'author',
              name: 'Автор',
              role: 'writer',
              providerId: 'mock-provider',
              modelId: 'mock-gpt-4o',
              simplePrompt: 'Напиши структурированный черновик по запросу пользователя: {{user_input}}',
              promptRack: [
                {
                  id: 'r-author-1',
                  type: 'persona',
                  title: 'Роль: Автор',
                  content: 'Ты опытный технический автор. Создай развёрнутый и понятный черновик по теме «{{room_topic}}».',
                  enabled: true
                },
                {
                  id: 'r-author-2',
                  type: 'context',
                  title: 'Входная задача',
                  content: 'Запрос пользователя: {{user_input}}',
                  enabled: true
                }
              ]
            },
            {
              id: 'critic',
              name: 'Критик',
              role: 'reviewer',
              providerId: 'mock-provider',
              modelId: 'mock-reasoning-r1',
              simplePrompt: 'Проанализируй черновик Автора и укажи 3 конкретных пункта для улучшения.',
              promptRack: [
                {
                  id: 'r-critic-1',
                  type: 'persona',
                  title: 'Роль: Критик',
                  content: 'Ты независимый эксперт-рецензент. Найди логические пробелы, неточности и предложи конкретные правки.',
                  enabled: true
                }
              ]
            },
            {
              id: 'editor',
              name: 'Редактор',
              role: 'editor',
              providerId: 'mock-provider',
              modelId: 'mock-gpt-4o',
              simplePrompt: 'Объедини черновик Автора и замечания Критика в финальный отполированный текст.',
              promptRack: [
                {
                  id: 'r-editor-1',
                  type: 'persona',
                  title: 'Роль: Главный редактор',
                  content: 'Собери финальную версию документа, учтя все замечания Критика и сохранив структуру Автора.',
                  enabled: true
                }
              ]
            }
          ],
          routingRules: [
            {
              id: 'rule-step-1-user-to-author',
              name: '1. Пользователь → Автор',
              enabled: true,
              priority: 10,
              conditionType: 'keyword_regex',
              conditionValue: '.*',
              sourceAgentIds: [USER_ID],
              targetAgentIds: ['author'],
              targetBus: BUS_TYPE.PUBLIC
            },
            {
              id: 'rule-step-2-author-to-critic',
              name: '2. Автор → Критик',
              enabled: true,
              priority: 20,
              conditionType: 'keyword_regex',
              conditionValue: '.*',
              sourceAgentIds: ['author'],
              targetAgentIds: ['critic'],
              targetBus: BUS_TYPE.PUBLIC
            },
            {
              id: 'rule-step-3-critic-to-editor',
              name: '3. Критик → Редактор',
              enabled: true,
              priority: 30,
              conditionType: 'keyword_regex',
              conditionValue: '.*',
              sourceAgentIds: ['critic'],
              targetAgentIds: ['editor'],
              targetBus: BUS_TYPE.PUBLIC
            }
          ],
          messages: []
        })
      };
    }
  },
  {
    id: 'blank-canvas',
    title: 'Пустой холст',
    description: 'Чистая комната в Pro-режиме для самостоятельной сборки агентов, правил Patchbay и Cloudflare Worker.',
    recommendedMode: 'pro',
    badge: 'Пустой холст',
    build() {
      return {
        mode: 'pro',
        providers: [
          {
            id: 'mock-provider',
            name: 'PRISM Mock Simulator',
            protocol: 'mock',
            baseUrl: '',
            models: ['mock-gpt-4o']
          }
        ],
        workspace: createWorkspaceSchema({
          id: `room-blank-${Date.now()}`,
          name: 'Чистый проект',
          maxAutoSteps: 12,
          agents: [],
          routingRules: [],
          messages: []
        })
      };
    }
  }
]);

/**
 * Применяет выбранный стартовый шаблон к хранилищу состояния ядра.
 * @param {import('../core/state-store.js').StateStore} store
 * @param {string} templateId
 */
export function applyProjectTemplate(store, templateId) {
  const tpl = PROJECT_TEMPLATES.find((t) => t.id === templateId) || PROJECT_TEMPLATES[0];
  const built = tpl.build();

  store.set('studio.mode', built.mode);
  if (Array.isArray(built.providers) && built.providers.length > 0) {
    const existingProviders = store.get('studio.providers') || [];
    const mergedProviders = [...existingProviders];
    for (const p of built.providers) {
      if (!mergedProviders.some((ep) => ep.id === p.id)) {
        mergedProviders.push(p);
      }
    }
    store.set('studio.providers', mergedProviders);
  }
  store.set('workspace', built.workspace);
  return tpl;
}
