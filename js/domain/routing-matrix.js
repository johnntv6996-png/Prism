/**
 * @fileoverview Универсальная матрица маршрутизации без хардкода приоритетов (ТЗ 5, 6).
 * Поддерживает линейные цепочки, Fan-out, Join/Barrier и условные переходы.
 * @module domain/routing-matrix
 */

import { BUS_TYPE, USER_ID } from '../core/types.js';

/**
 * Извлекает явные @упоминания из текста сообщения.
 * @param {string} text
 * @returns {string[]}
 */
export function extractMentions(text) {
  const matches = String(text || '').match(/@([a-zA-Z0-9_-]+)/g) || [];
  return Array.from(new Set(matches.map((m) => m.slice(1))));
}

/**
 * Вычисляет список узлов-агентов, которые должны запуститься после очередного сообщения.
 * @param {{
 *   message: { id: string, senderId: string, text: string, bus?: string, step?: number },
 *   agents: Array<Object>,
 *   rules: Array<Object>,
 *   stepCount: number,
 *   completedInWave?: string[],
 *   manualTargetIds?: string[]
 * }} params
 * @returns {Array<{ agentId: string, targetBus: string, reason: string, ruleId: string }>}
 */
export function evaluateRoutingMatrix(params) {
  const {
    message,
    agents = [],
    rules = [],
    stepCount = 0,
    completedInWave = [],
    manualTargetIds = []
  } = params;

  const activeAgentIds = new Set(agents.map((a) => a.id));
  /** @type {Map<string, { agentId: string, targetBus: string, reason: string, ruleId: string }>} */
  const scheduled = new Map();

  const addTarget = (agentId, targetBus, reason, ruleId) => {
    if (!activeAgentIds.has(agentId)) return;
    if (agentId === message.senderId) return; // Защита от мгновенного самовызова
    if (!scheduled.has(agentId)) {
      scheduled.set(agentId, {
        agentId,
        targetBus: targetBus || BUS_TYPE.PUBLIC,
        reason,
        ruleId
      });
    }
  };

  // 1. Ручной триггер (если пользователь или кнопка явно запустили конкретных агентов)
  if (manualTargetIds.length > 0) {
    for (const targetId of manualTargetIds) {
      addTarget(targetId, message.bus || BUS_TYPE.PUBLIC, 'Ручной запуск узла', 'manual-trigger');
    }
    return Array.from(scheduled.values());
  }

  // 2. Правила матрицы маршрутизации сверху вниз (как правила фаервола — ТЗ 6)
  const sortedRules = [...rules]
    .filter((r) => r.enabled !== false)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

  const mentions = extractMentions(message.text);

  for (const rule of sortedRules) {
    if (
      Array.isArray(rule.sourceAgentIds) &&
      rule.sourceAgentIds.length > 0 &&
      !rule.sourceAgentIds.includes(message.senderId)
    ) {
      continue;
    }

    const matched = matchRuleCondition(rule, message, mentions, stepCount, completedInWave);
    if (!matched.ok) continue;

    if (rule.conditionType === 'all') {
      for (const agent of agents) {
        addTarget(agent.id, rule.targetBus, matched.reason, rule.id);
      }
      continue;
    }

    if (rule.conditionType === 'mention' && (!rule.targetAgentIds || rule.targetAgentIds.length === 0)) {
      for (const mentionedId of mentions) {
        if (mentionedId !== 'all') {
          addTarget(mentionedId, rule.targetBus, matched.reason, rule.id);
        }
      }
      continue;
    }

    for (const targetId of rule.targetAgentIds || []) {
      addTarget(targetId, rule.targetBus, matched.reason, rule.id);
    }
  }

  // 3. Базовое поведение при прямом обращении пользователя, если правила не перехватили маршрут
  if (scheduled.size === 0 && message.senderId === USER_ID) {
    if (mentions.includes('all')) {
      for (const agent of agents) {
        addTarget(agent.id, BUS_TYPE.PUBLIC, 'Прямое обращение @all', 'builtin-all');
      }
    } else if (mentions.length > 0) {
      for (const mId of mentions) {
        addTarget(mId, BUS_TYPE.PUBLIC, `Явное упоминание @${mId}`, 'builtin-mention');
      }
    } else if (agents.length > 0) {
      addTarget(agents[0].id, BUS_TYPE.PUBLIC, 'Первый активный агент комнаты', 'builtin-default');
    }
  }

  return Array.from(scheduled.values());
}

function matchRuleCondition(rule, message, mentions, stepCount, completedInWave) {
  switch (rule.conditionType) {
    case 'mention': {
      const expected = String(rule.conditionValue || '').replace(/^@/, '').trim();
      if (!expected && mentions.length > 0) {
        return { ok: true, reason: `Упоминание @${mentions.join(', @')}` };
      }
      if (expected && mentions.includes(expected)) {
        return { ok: true, reason: `Сработало упоминание @${expected}` };
      }
      return { ok: false };
    }

    case 'all': {
      if (mentions.includes('all')) {
        return { ok: true, reason: 'Обращение ко всем (@all)' };
      }
      return { ok: false };
    }

    case 'keyword_regex': {
      const pattern = String(rule.conditionValue || '').trim();
      if (!pattern) return { ok: false };
      try {
        const rx = new RegExp(pattern, 'i');
        if (rx.test(message.text || '')) {
          return { ok: true, reason: `Совпадение по шаблону /${pattern}/` };
        }
      } catch {
        if ((message.text || '').toLowerCase().includes(pattern.toLowerCase())) {
          return { ok: true, reason: `Совпадение по ключевому слову "${pattern}"` };
        }
      }
      return { ok: false };
    }

    case 'json_field': {
      const [fieldPath, expectedVal] = String(rule.conditionValue || '').split('=').map((s) => s.trim());
      if (!fieldPath) return { ok: false };
      try {
        const cleaned = String(message.text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        const actual = fieldPath.split('.').reduce((acc, k) => (acc != null ? acc[k] : undefined), parsed);
        if (expectedVal === undefined && actual !== undefined) {
          return { ok: true, reason: `JSON-поле "${fieldPath}" присутствует` };
        }
        if (String(actual) === expectedVal) {
          return { ok: true, reason: `JSON-поле ${fieldPath} == ${expectedVal}` };
        }
      } catch {
        return { ok: false };
      }
      return { ok: false };
    }

    case 'step_number': {
      const targetStep = Number(rule.conditionValue);
      if (Number.isFinite(targetStep) && stepCount === targetStep) {
        return { ok: true, reason: `Достигнут шаг #${targetStep}` };
      }
      return { ok: false };
    }

    case 'barrier': {
      const required = Array.isArray(rule.barrierWaitForIds) ? rule.barrierWaitForIds : [];
      if (required.length === 0) return { ok: false };
      const doneSet = new Set(completedInWave);
      const allDone = required.every((id) => doneSet.has(id));
      if (allDone) {
        return { ok: true, reason: `Барьерная синхронизация (${required.join(' + ')})` };
      }
      return { ok: false };
    }

    default:
      return { ok: false };
  }
}
