/**
 * @fileoverview Фоновый планировщик таймеров очереди в Web Worker (ТЗ 5, 13, 14).
 * Защищает мультиагентные цепочки от троттлинга в неактивных вкладках.
 * @module workers/queue-scheduler.worker
 */

const timers = new Map();

self.onmessage = (event) => {
  const msg = event.data || {};
  const tid = msg.id ?? msg.timerId;

  if (msg.type === 'delay' || msg.type === 'schedule') {
    const ms = Math.max(0, Number(msg.delayMs) || 0);
    const handle = setTimeout(() => {
      timers.delete(tid);
      self.postMessage({ type: 'fired', id: tid, timerId: tid, timestamp: Date.now() });
    }, ms);
    timers.set(tid, handle);
    return;
  }

  if (msg.type === 'cancel' && tid !== undefined) {
    const handle = timers.get(tid);
    if (handle) {
      clearTimeout(handle);
      timers.delete(tid);
    }
    return;
  }

  if (msg.type === 'clearAll') {
    for (const handle of timers.values()) {
      clearTimeout(handle);
    }
    timers.clear();
  }
};
