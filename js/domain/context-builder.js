/**
 * @fileoverview Конвейер сборки контекста с квотами токенов, фильтрацией по шинам,
 * матрицей совместимости Vision и данными для Context X-Ray (ТЗ 6, 8, 9).
 * Чистый слой Domain — не зависит от DOM.
 * @module domain/context-builder
 */

import { BUS_TYPE, USER_ID } from '../core/types.js';
import { compileAgentSystemPrompt, estimateTokenCount } from './prompt-compiler.js';

/**
 * Собирает контекстный пакет для запроса агента и формирует телеметрию для Context X-Ray.
 * @param {{
 *   agent: Object,
 *   workspace: Object,
 *   userInput?: string,
 *   lastAgentOutput?: string,
 *   studioMode?: 'simple'|'pro',
 *   disabledLayerIds?: string[]
 * }} options
 */
export function buildContextPackage(options) {
  const {
    agent,
    workspace,
    userInput = '',
    lastAgentOutput = '',
    studioMode = 'pro',
    disabledLayerIds = []
  } = options;

  const disabledSet = new Set(disabledLayerIds);
  const totalBudget = Number(workspace?.limits?.contextBudgetTokens ?? 8192);
  let usedTokens = 0;
  const xrayLayers = [];

  // 1. Системный стек (Prompt Rack + переменные)
  const compiledSystem = compileAgentSystemPrompt({
    agent,
    workspace,
    userInput,
    lastAgentOutput,
    mode: studioMode
  });

  const systemSections = [];
  const systemItems = [];

  if (!disabledSet.has('layer:system') && compiledSystem) {
    const sysTok = estimateTokenCount(compiledSystem);
    systemSections.push(compiledSystem);
    usedTokens += sysTok;
    systemItems.push({
      id: 'compiled-system',
      title: 'Системная инструкция',
      text: compiledSystem,
      tokens: sysTok
    });
  }

  xrayLayers.push({
    id: 'system',
    label: 'Системный стек',
    tokens: systemItems.reduce((s, i) => s + i.tokens, 0),
    items: systemItems
  });

  // 2. Память комнаты (Memory Bank)
  const memoryEntries = Object.entries(workspace?.memoryBank || {});
  const memoryItems = [];
  if (!disabledSet.has('layer:memory') && memoryEntries.length > 0) {
    const memLines = memoryEntries.map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
    const memBlock = `[Memory Bank]
${memLines.join('
')}`;
    const memTok = estimateTokenCount(memBlock);
    systemSections.push(memBlock);
    usedTokens += memTok;
    for (const [k, v] of memoryEntries) {
      memoryItems.push([k, v]);
    }
  }

  xrayLayers.push({
    id: 'memory',
    label: 'Память (Memory Bank)',
    tokens: memoryItems.reduce((s, [k, v]) => s + estimateTokenCount(`${k}: ${v}`), 0),
    items: memoryItems
  });

  // 3. Временные закрепления (TTL Pins / Smart Pin)
  const pins = Array.isArray(workspace?.ttlPins) ? workspace.ttlPins : [];
  const pinItems = [];
  if (!disabledSet.has('layer:pins') && pins.length > 0) {
    const pinTexts = [];
    for (const pin of pins) {
      const pText = String(pin.text || '').trim();
      if (!pText) continue;
      pinTexts.push(pText);
      pinItems.push({
        id: pin.id || `pin-${pinItems.length}`,
        text: pText,
        remainingSteps: Number(pin.remainingSteps ?? 1),
        tokens: estimateTokenCount(pText)
      });
    }
    if (pinTexts.length > 0) {
      const pinBlock = `[Pinned Context]
${pinTexts.join('
')}`;
      const pinTok = estimateTokenCount(pinBlock);
      systemSections.push(pinBlock);
      usedTokens += pinTok;
    }
  }

  xrayLayers.push({
    id: 'pins',
    label: 'Smart / TTL Pins',
    tokens: pinItems.reduce((s, p) => s + p.tokens, 0),
    items: pinItems
  });

  // 4. Окно диалога с фильтрацией по шинам, видимостью истории и матрицей совместимости Vision
  const rawMessages = Array.isArray(workspace?.messages) ? workspace.messages : [];
  const visibilityMode = agent?.historyVisibility?.mode || 'all';
  const allowedSenders = new Set(agent?.historyVisibility?.allowedSenderIds || []);
  const supportsVision = Boolean(agent?.capabilities?.vision ?? /vision|gpt-4o|gemini|claude-3|claude-4|vl/i.test(agent?.modelId || ''));

  let filteredMessages = rawMessages.filter((msg) => {
    if (!msg) return false;
    // Скрытый канал internal видят только агенты, но не посторонние direct-чаты
    if (msg.bus === BUS_TYPE.DIRECT && msg.senderId !== USER_ID && msg.senderId !== agent.id && msg.targetAgentId !== agent.id) {
      return false;
    }
    if (visibilityMode === 'selected') {
      return msg.senderId === USER_ID || msg.senderId === agent.id || allowedSenders.has(msg.senderId);
    }
    return true;
  });

  if (visibilityMode === 'last_step' && filteredMessages.length > 1) {
    filteredMessages = filteredMessages.slice(-1);
  }

  const remainingBudget = Math.max(256, totalBudget - usedTokens);
  const selectedMessages = [];
  const historyItems = [];
  let historyTokens = 0;

  if (!disabledSet.has('layer:history')) {
    for (let i = filteredMessages.length - 1; i >= 0; i -= 1) {
      const m = filteredMessages[i];
      let msgText = String(m.text ?? m.content ?? '');

      // Матрица совместимости вложений (ТЗ 9): замена изображений текстовой заглушкой без Vision
      if (Array.isArray(m.attachments) && m.attachments.length > 0) {
        const attNotes = [];
        for (const att of m.attachments) {
          const isImage = String(att.mimeType || '').startsWith('image/');
          if (isImage && !supportsVision) {
            attNotes.push(`[Изображение "${att.name || 'image'}" заменено текстовой заглушкой: выбранная модель не поддерживает Vision]`);
          } else if (att.textContent) {
            attNotes.push(`[Вложение: ${att.name}]
${att.textContent}`);
          } else {
            attNotes.push(`[Файл: ${att.name} (${att.mimeType || 'binary'})]`);
          }
        }
        if (attNotes.length > 0) {
          msgText = `${msgText}
${attNotes.join('
')}`.trim();
        }
      }

      const tok = estimateTokenCount(msgText);
      if (historyTokens + tok > remainingBudget && selectedMessages.length > 0) {
        break;
      }

      historyTokens += tok;
      selectedMessages.unshift({
        role: m.senderId === agent.id ? 'assistant' : 'user',
        content: msgText,
        text: msgText,
        senderId: m.senderId,
        senderName: m.senderName
      });

      historyItems.unshift({
        id: m.id,
        senderId: m.senderId,
        tokens: tok
      });
    }
  }

  usedTokens += historyTokens;
  xrayLayers.push({
    id: 'history',
    label: 'Окно диалога',
    tokens: historyTokens,
    items: historyItems
  });

  return {
    systemPrompt: systemSections.join('

'),
    messages: selectedMessages,
    xray: {
      totalBudget,
      usedTokens,
      layers: xrayLayers
    }
  };
}

export const buildAgentContext = buildContextPackage;
