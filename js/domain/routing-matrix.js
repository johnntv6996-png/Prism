/**
 * @fileoverview Универсальная декларативная матрица маршрутизации (Routing Matrix — ТЗ 5, 6).
 * Чистый слой Domain без хардкода ролей.
 * @module domain/routing-matrix
 */

import { BUS_TYPE, USER_ID } from '../core/types.js';

export function resolveNextTargets(context) {
  const {
    message,
    agents = [],
    rules = [],
    stepNumber = 1,
    completedAgentIdsInTurn = [],
    manualTriggerRuleId = null
  } = context;

  const activeAgents = new Map(agents.map((a) => [a.id, a]));
  if (activeAgents.size === 0) return [];

  const text = String(message?.content ?? message?.text ?? '');
  const senderId = message?.senderId || USER_ID;
  const isUserSender = senderId === USER_ID;

  const sortedRules = [...rules]
    .filter((r) => r && r.enabled !== false)
    .sort((a, b) => Number(a.priority ?? 100) - Number(b.priority ?? 100));

  const triggers = [];
  const seenAgentIds = new Set();

  const addTarget = (agentId, ruleId, reason, targetBus = BUS_TYPE.PUBLIC, stopAfterFirst = false) => {
    if (!activeAgents.has(agentId)) return false;
    if (agentId === senderId) return false;
    if (seenAgentIds.has(agentId)) return false;
    seenAgentIds.add(agentId);
    triggers.push({ agentId, ruleId, reason, targetBus });
    return stopAfterFirst;
  };

  // 1. Ручной триггер (ТЗ 6)
  if (manualTriggerRuleId) {
    const rule = sortedRules.find((r) => r.id === manualTriggerRuleId);
    if (rule) {
      for (const targetId of rule.targetAgentIds || []) {
        addTarget(targetId, rule.id, `Ручной триггер: ${rule.name}`, rule.targetBus);
      }
      return triggers;
    }
  }

  // 2. Явное обращение ко всем (@all)
  if (/(^|\s)@all\b/i.test(text)) {
    for (const agent of agents) {
      addTarget(agent.id, 'builtin-all', 'Обращение ко всем (@all)', BUS_TYPE.PUBLIC);
    }
  }

  // 3. Явные упоминания агентов (@id)
  const mentionMatches = text.matchAll(/(?:^|\s)@([a-zA-Z0-9_-]+)/g);
  for (const match of mentionMatches) {
    const mentionedId = match[1];
    if (mentionedId.toLowerCase() !== 'all' && activeAgents.has(mentionedId)) {
      addTarget(mentionedId, 'builtin-mention', `Явное упоминание @${mentionedId}`, BUS_TYPE.PUBLIC);
    }
  }

  // 4. Декларативная таблица правил (сверху вниз; первое сработавшее правило с флагом stopProcessing или по умолчанию)
  for (const rule of sortedRules) {
    if (rule.conditionType === 'manual') continue;
    const matched = evaluateRuleCondition(rule, {
      text,
      senderId,
      stepNumber,
      completedAgentIdsInTurn,
      activeAgents
    });

    if (matched.ok) {
      const candidateIds =
        rule.conditionType === 'all' && (!rule.targetAgentIds || rule.targetAgentIds.length === 0)
          ? agents.map((a) => a.id)
          : rule.targetAgentIds || [];

      for (const targetId of candidateIds) {
        addTarget(targetId, rule.id, matched.reason, rule.targetBus);
      }
      if (rule.stopOnMatch !== false && triggers.length > 0) {
        break;
      }
    }
  }

  // 5. Fallback для пользователя без упоминаний и совпавших правил -> первый агент
  if (isUserSender && triggers.length === 0 && agents.length > 0) {
    addTarget(agents[0].id, 'builtin-default', 'Сообщение пользователя первому агенту', BUS_TYPE.PUBLIC);
  }

  return triggers;
}

function evaluateRuleCondition(rule, ctx) {
  const { text, stepNumber, completedAgentIdsInTurn, activeAgents } = ctx;
  const val = rule.conditionValue;

  switch (rule.conditionType) {
    case 'mention': {
      const targetMention = String(val || '').replace(/^@/, '').trim();
      if (!targetMention) return { ok: false };
      const re = new RegExp(`(?:^|\\s)@${escapeRegExp(targetMention)}\\b`, 'i');
      return re.test(text)
        ? { ok: true, reason: `Правило «${rule.name}»: упоминание @${targetMention}` }
        : { ok: false };
    }

    case 'all': {
      return /(?:^|\s)@all/i.test(text)
        ? { ok: true, reason: `Правило «${rule.name}»: обращение @all` }
        : { ok: false };
    }

    case 'keyword_regex': {
      const pattern = String(val || '').trim();
      if (!pattern) return { ok: false };
      try {
        const re = new RegExp(pattern, 'i');
        return re.test(text)
          ? { ok: true, reason: `Правило «${rule.name}»: совпадение с /${pattern}/` }
          : { ok: false };
      } catch {
        return text.toLowerCase().includes(pattern.toLowerCase())
          ? { ok: true, reason: `Правило «${rule.name}»: ключевое слово "${pattern}"` }
          : { ok: false };
      }
    }

    case 'json_field': {
      const [fieldPath, expected] = String(val || '').split('=').map((s) => s.trim());
      if (!fieldPath) return { ok: false };
      const parsed = tryExtractJson(text);
      if (!parsed || typeof parsed !== 'object') return { ok: false };
      const actual = getByPath(parsed, fieldPath);
      if (actual === undefined) return { ok: false };
      if (expected === undefined || String(actual) === expected) {
        return { ok: true, reason: `Правило «${rule.name}»: JSON ${fieldPath}=${actual}` };
      }
      return { ok: false };
    }

    case 'step_number': {
      const expectedStep = Number(val);
      return Number.isFinite(expectedStep) && stepNumber === expectedStep
        ? { ok: true, reason: `Правило «${rule.name}»: шаг №${stepNumber}` }
        : { ok: false };
    }

    case 'barrier': {
      const requiredIds = Array.isArray(val)
        ? val
        : String(val || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      const validRequired = requiredIds.filter((id) => activeAgents.has(id));
      if (validRequired.length === 0) return { ok: false };
      const completedSet = new Set(completedAgentIdsInTurn);
      const allReady = validRequired.every((id) => completedSet.has(id));
      return allReady
        ? { ok: true, reason: `Барьер «${rule.name}»: завершены (${validRequired.join(', ')})` }
        : { ok: false };
    }

    default:
      return { ok: false };
  }
}

function tryExtractJson(text) {
  const trimmed = text.trim();
  const blockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = blockMatch ? blockMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function getByPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc && typeof acc === 'object' ? acc[key] : undefined), obj);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
