/**
 * @fileoverview Типизированная шина событий микроядра (Typed Event Bus — ТЗ 13).
 * Не зависит от браузерного DOM и совместима с Node.js и Web Workers.
 * @module core/event-bus
 */

export class TypedEventBus {
  /**
   * @param {{ onError?: (err: unknown, eventName: string) => void }} [options]
   */
  constructor(options = {}) {
    /** @type {Map<string, Set<(payload: any, meta: { event: string, timestamp: number }) => void>>} */
    this._listeners = new Map();
    this._onError = typeof options.onError === 'function' ? options.onError : null;
  }

  /**
   * Подписка на событие с поддержкой AbortSignal для автоматической отписки (ТЗ 13).
   * @template T
   * @param {string} eventName
   * @param {(payload: T, meta: { event: string, timestamp: number }) => void} handler
   * @param {{ signal?: AbortSignal, once?: boolean }} [options]
   * @returns {() => void} Функция отписки
   */
  on(eventName, handler, options = {}) {
    if (!eventName || typeof eventName !== 'string') {
      throw new TypeError('Имя события должно быть непустой строкой.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Обработчик события должен быть функцией.');
    }

    const { signal, once = false } = options;
    if (signal?.aborted) {
      return () => {};
    }

    let bucket = this._listeners.get(eventName);
    if (!bucket) {
      bucket = new Set();
      this._listeners.set(eventName, bucket);
    }

    const wrapped = (payload, meta) => {
      if (once) {
        this.off(eventName, wrapped);
      }
      handler(payload, meta);
    };

    bucket.add(wrapped);

    const unsubscribe = () => {
      this.off(eventName, wrapped);
    };

    if (signal) {
      signal.addEventListener('abort', unsubscribe, { once: true });
    }

    return unsubscribe;
  }

  /**
   * Однократная подписка на событие.
   * @template T
   * @param {string} eventName
   * @param {(payload: T, meta: { event: string, timestamp: number }) => void} handler
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {() => void}
   */
  once(eventName, handler, options = {}) {
    return this.on(eventName, handler, { ...options, once: true });
  }

  /**
   * Отписка от события.
   * @param {string} eventName
   * @param {Function} handler
   */
  off(eventName, handler) {
    const bucket = this._listeners.get(eventName);
    if (!bucket) return;
    bucket.delete(handler);
    if (bucket.size === 0) {
      this._listeners.delete(eventName);
    }
  }

  /**
   * Публикация события с изоляцией сбоев отдельных подписчиков.
   * @template T
   * @param {string} eventName
   * @param {T} [payload]
   * @returns {number} Количество вызванных обработчиков
   */
  emit(eventName, payload) {
    const bucket = this._listeners.get(eventName);
    if (!bucket || bucket.size === 0) return 0;

    const meta = Object.freeze({
      event: eventName,
      timestamp: Date.now()
    });

    let invoked = 0;
    for (const listener of Array.from(bucket)) {
      try {
        listener(payload, meta);
        invoked += 1;
      } catch (err) {
        if (this._onError) {
          this._onError(err, eventName);
        } else {
          console.error(`[PRISM EventBus] Ошибка в обработчике "${eventName}":`, err);
        }
      }
    }
    return invoked;
  }

  /**
   * Возвращает количество активных слушателей (используется в тестах утечек памяти — ТЗ 15).
   * @param {string} [eventName]
   * @returns {number}
   */
  listenerCount(eventName) {
    if (eventName) {
      return this._listeners.get(eventName)?.size ?? 0;
    }
    let total = 0;
    for (const bucket of this._listeners.values()) {
      total += bucket.size;
    }
    return total;
  }

  /**
   * Полная очистка всех подписок.
   */
  clear() {
    this._listeners.clear();
  }
}
