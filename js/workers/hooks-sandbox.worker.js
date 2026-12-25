/**
 * @fileoverview Изолированный Web Worker для выполнения пользовательских Pre/Post-хуков (ТЗ 5, 11, 13).
 * Без доступа к DOM, IndexedDB, localStorage и fetch.
 * @module workers/hooks-sandbox.worker
 */

self.onmessage = async (event) => {
  const data = event.data || {};
  const reqId = data.id ?? data.requestId;
  const code = String(data.code ?? data.hookCode ?? '').trim();
  const payload = data.payload || {};

  if (!code) {
    self.postMessage({ id: reqId, requestId: reqId, ok: true, result: payload });
    return;
  }

  try {
    const fn = new Function('payload', 'context', `'use strict';\n${code}`);
    const out = await fn(payload, payload);
    const normalizedResult =
      typeof out === 'string'
        ? { ...payload, text: out }
        : out && typeof out === 'object'
        ? out
        : payload;
    self.postMessage({ id: reqId, requestId: reqId, ok: true, result: normalizedResult });
  } catch (err) {
    self.postMessage({ id: reqId, requestId: reqId, ok: false, error: err?.message || String(err) });
  }
};
