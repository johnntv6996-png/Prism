/**
 * @fileoverview Предохранители (Guardrails — ТЗ 8): детектор зацикливания Stagnation Guard,
 * жёсткие лимиты шагов/токенов/стоимости и учёт расхода.
 * @module domain/guardrails
 */

export function detectStagnation(recentAgentTexts, windowSize = 3, similarityThreshold = 0.92) {
  if (!Array.isArray(recentAgentTexts) || recentAgentTexts.length < windowSize || windowSize < 2) {
    return { stagnated: false };
  }

  const slice = recentAgentTexts.slice(-windowSize);
  const tokenized = slice.map((text) => {
    const clean = String(text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ');
    return new Set(clean.split(/\s+/).filter(Boolean));
  });

  if (tokenized.some((set) => set.size === 0)) {
    return { stagnated: false };
  }

  const base = tokenized[0];
  let totalSim = 0;
  for (let i = 1; i < tokenized.length; i += 1) {
    const current = tokenized[i];
    let intersection = 0;
    for (const token of base) {
      if (current.has(token)) intersection += 1;
    }
    const union = base.size + current.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    totalSim += jaccard;
  }

  const avgSimilarity = totalSim / (tokenized.length - 1);
  if (avgSimilarity >= similarityThreshold) {
    return {
      stagnated: true,
      reason: `Обнаружено зацикливание (сходство ответов ${Math.round(avgSimilarity * 100)}% за ${windowSize} шага).`
    };
  }

  return { stagnated: false };
}

export function checkExecutionLimits({ stepCount, maxAutoSteps, totalTokens, maxSessionTokens, totalCostUsd, maxSessionCostUsd }) {
  if (Number.isFinite(maxAutoSteps) && stepCount >= maxAutoSteps) {
    return { exceeded: true, reason: `Достигнут лимит шагов очереди (maxAutoSteps = ${maxAutoSteps}).` };
  }
  if (Number.isFinite(maxSessionTokens) && maxSessionTokens > 0 && totalTokens >= maxSessionTokens) {
    return { exceeded: true, reason: `Достигнут лимит токенов сессии (${totalTokens} / ${maxSessionTokens}).` };
  }
  if (Number.isFinite(maxSessionCostUsd) && maxSessionCostUsd > 0 && totalCostUsd >= maxSessionCostUsd) {
    return { exceeded: true, reason: `Достигнут лимит бюджета сессии ($${totalCostUsd.toFixed(4)} / $${maxSessionCostUsd.toFixed(2)}).` };
  }
  return { exceeded: false };
}

export function estimateSessionCostUsd(usage, pricing = {}) {
  const inputPrice = Number(pricing.inputPer1M ?? 0.5);
  const outputPrice = Number(pricing.outputPer1M ?? 1.5);
  const inCost = ((usage.inputTokens || usage.promptTokens || 0) / 1_000_000) * inputPrice;
  const outCost = ((usage.outputTokens || usage.completionTokens || 0) / 1_000_000) * outputPrice;
  return Number((inCost + outCost).toFixed(6));
}
