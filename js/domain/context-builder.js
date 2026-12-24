/**
 * @fileoverview Конвейер сборки контекста с квотами токенов и Context X-Ray (ТЗ 6, 8, 9).
 * @module domain/context-builder
 */

import { BUS_TYPE, USER_ID } from '../core/types.js';
import { compileAgentPrompt, estimateTokenCount } from './prompt-compiler.js';

/**
 * Формирует пакет контекста для запроса к LLM и телеметрию для инспектора «Рентген пакета» (Context X-Ray).
 * @param {{
 *   agent: Object,
 *   workspace: Object,
 *   mode?: 'simple'|'pro',
 *   targetBus?: string,
 *   supportsVision?: boolean,
 *   tokenBudget?: number,
 *   excludedChunkIds?: string[]
 * }} params
 */
export function buildAgentContextPacket(params) {
  const {
    agent,
    workspace,
    mode = 'simple',
    targetBus = BUS_TYPE.PUBLIC,
    supportsVision = true,
    tokenBudget = 8192,
    excludedChunkIds = []
  } = params;

  const excludedSet = new Set(excludedChunkIds);
  const messages = Array.isArray(workspace.messages) ? workspace.messages : [];
  const lastUserMsg = [...messages].reverse().find((m) => m.senderId === USER_ID);
  const lastAgentMsg = [...messages].reverse().find((m) => m.senderId !== USER_ID);

  const contextVars = {
    ...(workspace.variables || {}),
    user_input: lastUserMsg?.text || '',
    last_agent_output: lastAgentMsg?.text || '',
    room_topic: workspace.name || ''
  };

  // 1. Системный стек (Prompt Rack)
  const { compiledPrompt, layers } = compileAgentPrompt({
    agent,
    mode,
    contextVars,
    disabledLayerIds: excludedChunkIds
  });

  // 2. Сводка и структурированная память (Memory Bank)
  const memoryEntries = Object.entries(workspace.memoryBank || {}).filter(
    ([k]) => !excludedSet.has(`mem:${k}`)
  );
  const memoryText =
    memoryEntries.length > 0
      ? `[Memory Bank]\n${memoryEntries.map(([k, v]) => `- ${k}: ${v}`).join('\n')}`
      : '';

  // 3. Закреплённые фрагменты (Smart Pin / TTL Pins)
  const activePins = (workspace.ttlPins || []).filter(
    (pin) => (pin.remainingSteps ?? 1) > 0 && !excludedSet.has(`pin:${pin.id}`)
  );
  const pinsText =
    activePins.length > 0 ? `[Pinned Context]\n${activePins.map((p) => p.text).join('\n---\n')}` : '';

  // 4. Фильтрация истории диалога по шинам и правилам видимости агента (ТЗ 5, 6)
  const visibleMessages = filterVisibleHistory(messages, agent, targetBus).filter(
    (m) => !excludedSet.has(`msg:${m.id}`)
  );

  // Расчёт бюджетов слоёв (ТЗ 8)
  const systemTokens = estimateTokenCount(compiledPrompt);
  const memoryTokens = estimateTokenCount(memoryText);
  const pinsTokens = estimateTokenCount(pinsText);
  const fixedTokens = systemTokens + memoryTokens + pinsTokens;

  const historyBudget = Math.max(512, tokenBudget - fixedTokens);
  const selectedMessages = [];
  let historyTokens = 0;

  for (let i = visibleMessages.length - 1; i >= 0; i -= 1) {
    const msg = visibleMessages[i];
    const formatted = formatMessageForContext(msg, supportsVision);
    const msgTokens = estimateTokenCount(formatted.text);
    if (historyTokens + msgTokens > historyBudget && selectedMessages.length > 0) {
      break;
    }
    selectedMessages.unshift(formatted);
    historyTokens += msgTokens;
  }

  const systemCombined = [compiledPrompt, memoryText, pinsText].filter(Boolean).join('\n\n');

  const xray = {
    totalBudget: tokenBudget,
    usedTokens: fixedTokens + historyTokens,
    layers: [
      { id: 'system', label: 'Системный стек', tokens: systemTokens, items: layers },
      { id: 'memory', label: 'Память (Memory Bank)', tokens: memoryTokens, items: memoryEntries },
      { id: 'pins', label: 'Smart / TTL Pins', tokens: pinsTokens, items: activePins },
      {
        id: 'history',
        label: 'Окно диалога',
        tokens: historyTokens,
        items: selectedMessages.map((m) => ({ id: m.id, senderId: m.senderId, tokens: estimateTokenCount(m.text) }))
      }
    ]
  };

  return {
    systemPrompt: systemCombined,
    messages: selectedMessages,
    xray
  };
}

function filterVisibleHistory(messages, agent, targetBus) {
  const busFiltered = messages.filter((m) => {
    const msgBus = m.bus || BUS_TYPE.PUBLIC;
    if (msgBus === BUS_TYPE.PUBLIC) return true;
    if (msgBus === targetBus) return true;
    if (msgBus === BUS_TYPE.DIRECT && (m.senderId === agent.id || m.recipientId === agent.id)) {
      return true;
    }
    return false;
  });

  const mode = agent.historyFilter?.mode || 'all';
  if (mode === 'last_step') {
    return busFiltered.slice(-1);
  }
  if (mode === 'user_and_selected') {
    const allowed = new Set([USER_ID, agent.id, ...(agent.historyFilter.allowedSenderIds || [])]);
    return busFiltered.filter((m) => allowed.has(m.senderId));
  }
  return busFiltered;
}

function formatMessageForContext(msg, supportsVision) {
  const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
  const processedAttachments = attachments.map((att) => {
    // Матрица совместимости: замена изображений на текстовую заглушку без Vision (ТЗ 9)
    if (att.kind === 'image' && !supportsVision) {
      return {
        ...att,
        kind: 'text-placeholder',
        fallbackText: `[Изображение: ${att.name || 'без имени'} — модель не поддерживает Vision]`
      };
    }
    return att;
  });

  const extraDescriptions = processedAttachments
    .filter((a) => a.fallbackText)
    .map((a) => a.fallbackText)
    .join('\n');

  const text = extraDescriptions ? `${msg.text || ''}\n${extraDescriptions}`.trim() : String(msg.text || '');

  return {
    id: msg.id,
    role: msg.senderId === USER_ID ? 'user' : 'assistant',
    senderId: msg.senderId,
    senderName: msg.senderName || msg.senderId,
    text,
    attachments: processedAttachments
  };
}
