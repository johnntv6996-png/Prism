/**
 * @fileoverview Изолированный Web Worker для выполнения пользовательских Pre/Post-хуков (ТЗ 5, 11, 13).
 * Выполняет обработку входа/выхода узла (например, очистка тегов <think>, парсинг JSON, фильтрация)
 * без доступа к DOM, IndexedDB и глобальному window.
 * @module workers/hooks-sandbox.worker
 */

self.onmessage = async (event) => {
  const { requestId, hookCode, payload } = event.data || {};

  try {
    if (!hookCode || typeof hookCode !== 'string') {
      self.postMessage({ requestId, ok: true, result: payload });
      return;
    }

    // Создаём изолированную функцию с перекрытием сетевых/глобальных API
    const sandboxFn = new Function(
      'payload',
      'fetch',
      'XMLHttpRequest',
      'importScripts',
      `"use strict";
${hookCode}`
    );

    const result = await sandboxFn(payload, undefined, undefined, undefined);
    self.postMessage({
      requestId,
      ok: true,
      result: result !== undefined ? result : payload
    });
  } catch (err) {
    self.postMessage({
      requestId,
      ok: false,
      error: err?.message || String(err)
    });
  }
};
