/**
 * @fileoverview Встроенный автономный Mock Simulator и Deterministic Chaos Simulator (ТЗ 3, 7, 15).
 * Позволяет работать в Demo Mode без API-ключа и проигрывать стресс-сценарии в тестах.
 * @module adapters/mock-simulator
 */

import { estimateTokenCount } from '../domain/prompt-compiler.js';

/**
 * Генерирует потоковый ответ без обращения к внешней сети (Demo Mode).
 * @param {{
 *   agent: Object,
 *   messages: Array<Object>,
 *   signal?: AbortSignal,
 *   chunkDelayMs?: number,
 *   cannedResponse?: string,
 *   onChunk?: (delta: string) => void,
 *   onRawEvent?: (evt: Object) => void
 * }} options
 */
export async function runMockStream(options) {
  const {
    agent,
    messages = [],
    signal,
    chunkDelayMs = 25,
    cannedResponse = null,
    onChunk,
    onRawEvent
  } = options;

  const lastMessage = messages[messages.length - 1];
  const promptPreview = String(lastMessage?.text || '').slice(0, 140);

  const responseText =
    cannedResponse ??
    `[Demo · ${agent?.name || 'Агент'}] Принято сообщение: «${promptPreview || 'Пустой запрос'}».
` +
      `Контекст обработан в автономном режиме PRISM Demo Sandbox без расхода API-баланса.`;

  const tokens = responseText.match(/\S+\s*/g) || [responseText];
  let accumulated = '';

  for (let i = 0; i < tokens.length; i += 1) {
    if (signal?.aborted) {
      throw new DOMException('Поток прерван пользователем (AbortController).', 'AbortError');
    }

    if (chunkDelayMs > 0) {
      await sleepWithSignal(chunkDelayMs, signal);
    }

    const piece = tokens[i];
    accumulated += piece;

    onRawEvent?.({
      type: 'sse_chunk',
      index: i,
      data: JSON.stringify({ choices: [{ delta: { content: piece } }] })
    });

    onChunk?.(piece);
  }

  onRawEvent?.({ type: 'sse_done', data: '[DONE]' });

  const inputTokens = messages.reduce((sum, m) => sum + estimateTokenCount(m.text), 0);
  const outputTokens = estimateTokenCount(accumulated);

  return {
    text: accumulated,
    usage: { inputTokens, outputTokens },
    isEstimatedUsage: true
  };
}

/**
 * Детерминированный симулятор хаоса для тестирования очереди (ТЗ 15):
 * имитирует задержки, обрывы связи, ошибки 429/401 и параллельные ответы.
 * @param {{
 *   scenario: Array<{ type: 'chunk'|'delay'|'error', value?: any, status?: number }>,
 *   signal?: AbortSignal,
 *   onChunk?: (delta: string) => void
 * }} options
 */
export async function runChaosScenario(options) {
  const { scenario = [], signal, onChunk } = options;
  let fullText = '';

  for (const step of scenario) {
    if (signal?.aborted) {
      throw new DOMException('Chaos-сценарий прерван.', 'AbortError');
    }

    if (step.type === 'delay') {
      await sleepWithSignal(Number(step.value) || 10, signal);
    } else if (step.type === 'error') {
      const err = new Error(step.value || `Simulated HTTP ${step.status || 500}`);
      err.status = step.status || 500;
      throw err;
    } else if (step.type === 'chunk') {
      const text = String(step.value || '');
      fullText += text;
      onChunk?.(text);
    }
  }

  return {
    text: fullText,
    usage: {
      inputTokens: 10,
      outputTokens: estimateTokenCount(fullText)
    },
    isEstimatedUsage: true
  };
}

function sleepWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Операция отменена.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Операция отменена.', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
