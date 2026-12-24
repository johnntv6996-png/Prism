/**
 * @fileoverview Предохранители (Guardrails): детектор зацикливания, лимиты шагов/токенов и стоимость (ТЗ 8).
 * @module domain/guardrails
 */

/**
 * Вычисляет коэффициент сходства Жаккара по словам для детекции семантических повторов (Stagnation Guard).
 * @param {string} textA
 * @param {string} textB
 * @returns {number} Значение от 0 до 1
 */
export function computeTextSimilarity(textA, textB) {
  const tokenize = (s) =>
    new Set(
      String(s || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );

  const setA = tokenize(textA);
  const setB = tokenize(textB);
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const word of setA) {
    if (setB.has(word)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Проверяет, не зациклились ли агенты на повторяющихся ответах N шагов подряд (ТЗ 8).
 * @param {Array<{ senderId: string, text: string }>} recentAgentOutputs
 * @param {{ windowSize?: number, threshold?: number }} [options]
 * @returns {{ stagnated: boolean, similarity: number, reason?: string }}
 */
export function detectStagnationLoop(recentAgentOutputs, options = {}) {
  const windowSize = options.windowSize ?? 3;
  const threshold = options.threshold ?? 0.85;

  if (!Array.isArray(recentAgentOutputs) || recentAgentOutputs.length < windowSize) {
    return { stagnated: false, similarity: 0 };
  }

  const tail = recentAgentOutputs.slice(-windowSize);
  const latest = tail[tail.length - 1];
  let maxSim = 0;

  for (let i = 0; i < tail.length - 1; i += 1) {
    const sim = computeTextSimilarity(tail[i].text, latest.text);
    if (sim > maxSim) maxSim = sim;
    if (sim < threshold) {
      return { stagnated: false, similarity: sim };
    }
  }

  return {
    stagnated: true,
    similarity: Number(maxSim.toFixed(3)),
    reason: `Обнаружено зацикливание (сходство ответов ${(maxSim * 100).toFixed(0)}% за ${windowSize} шага).`
  };
}

/**
 * Проверяет жёсткие лимиты шагов, токенов и бюджета сессии перед запуском очередного узла (ТЗ 8).
 * @param {{
 *   stepCount: number,
 *   maxAutoSteps: number,
 *   totalTokens: number,
 *   maxSessionTokens?: number,
 *   estimatedCostUsd: number,
 *   maxSessionCostUsd?: number
 * }} state
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function checkExecutionLimits(state) {
  if (state.stepCount >= state.maxAutoSteps) {
    return {
      allowed: false,
      reason: `Достигнут лимит шагов очереди (maxAutoSteps = ${state.maxAutoSteps}).`
    };
  }
  if (state.maxSessionTokens && state.totalTokens >= state.maxSessionTokens) {
    return {
      allowed: false,
      reason: `Достигнут лимит токенов сессии (${state.maxSessionTokens}).`
    };
  }
  if (state.maxSessionCostUsd && state.estimatedCostUsd >= state.maxSessionCostUsd) {
    return {
      allowed: false,
      reason: `Достигнут лимит стоимости сессии ($${state.maxSessionCostUsd}).`
    };
  }
  return { allowed: true };
}

/**
 * Расчёт стоимости запроса по тарифам модели ($ за 1M токенов).
 * @param {{ inputTokens: number, outputTokens: number }} usage
 * @param {{ inputPer1M?: number, outputPer1M?: number }} [pricing]
 * @returns {number}
 */
export function calculateUsageCostUsd(usage, pricing = {}) {
  const inRate = Number(pricing.inputPer1M) || 0;
  const outRate = Number(pricing.outputPer1M) || 0;
  const inCost = ((Number(usage.inputTokens) || 0) / 1_000_000) * inRate;
  const outCost = ((Number(usage.outputTokens) || 0) / 1_000_000) * outRate;
  return Number((inCost + outCost).toFixed(6));
}
