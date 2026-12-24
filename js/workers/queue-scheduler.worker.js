/**
 * @fileoverview Фоновый Web Worker планировщика таймеров очереди (ТЗ 13, 14, 16).
 * Предотвращает троттлинг таймеров setTimeout/setInterval браузером в неактивных вкладках,
 * чтобы длинные мультиагентные цепочки не зависали в фоне.
 * @module workers/queue-scheduler.worker
 */

const activeTimers = new Map();

self.onmessage = (event) => {
  const { type, timerId, delayMs } = event.data || {};

  if (type === 'schedule') {
    if (activeTimers.has(timerId)) {
      clearTimeout(activeTimers.get(timerId));
    }
    const handle = setTimeout(() => {
      activeTimers.delete(timerId);
      self.postMessage({ type: 'fired', timerId, timestamp: Date.now() });
    }, Math.max(0, Number(delayMs) || 0));

    activeTimers.set(timerId, handle);
  } else if (type === 'cancel') {
    if (activeTimers.has(timerId)) {
      clearTimeout(activeTimers.get(timerId));
      activeTimers.delete(timerId);
    }
  } else if (type === 'clearAll') {
    for (const handle of activeTimers.values()) {
      clearTimeout(handle);
    }
    activeTimers.clear();
  }
};
