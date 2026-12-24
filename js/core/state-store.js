/**
 * @fileoverview Реактивное хранилище состояния ядра (State Store — ТЗ 1, 13).
 * Обеспечивает иммутабельное чтение, точечную подписку по ключам и снимки состояния.
 * @module core/state-store
 */

import { CORE_EVENTS, KERNEL_STATUS, TRANSPORT_STATUS } from './types.js';

/**
 * Создаёт начальное состояние студии и активной комнаты.
 */
export function createInitialState() {
  return {
    studio: {
      mode: 'simple', // 'simple' | 'pro'
      theme: 'dark-studio', // 'dark-studio' | 'light-paper' | 'high-contrast'
      density: 'comfortable', // 'comfortable' | 'compact'
      mobileView: 'chat', // 'chat' | 'agents' | 'studio'
      activeInspectorTab: 'agents',
      bottomConsoleOpen: false,
      providers: [],
      workerPresets: [],
      promptTemplates: []
    },
    workspace: {
      id: 'default-room',
      name: 'Новая комната',
      ephemeral: false,
      errorPolicy: 'halt', // 'halt' | 'continue' (ТЗ 5)
      maxAutoSteps: 12,
      breakpoints: false,
      agents: [],
      routingRules: [],
      messages: [],
      assets: [],
      checkpoints: [],
      memoryBank: {}
    },
    runtime: {
      kernelStatus: KERNEL_STATUS.IDLE,
      transportStatus: TRANSPORT_STATUS.DIRECT,
      activeRunId: null,
      stepCount: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      agentStatuses: {}, // { [agentId]: AGENT_STATUS }
      executionTrace: []
    }
  };
}

export class StateStore {
  /**
   * @param {import('./event-bus.js').TypedEventBus} eventBus
   * @param {Object} [initialState]
   */
  constructor(eventBus, initialState = createInitialState()) {
    this._bus = eventBus;
    this._state = structuredClone(initialState);
    /** @type {Map<string, Set<(nextVal: any, prevVal: any) => void>>} */
    this._watchers = new Map();
  }

  /**
   * Возвращает текущее состояние (только для чтения).
   */
  getState() {
    return this._state;
  }

  /**
   * Получение значения по пути через точку (например, 'studio.mode').
   * @param {string} path
   * @returns {any}
   */
  get(path) {
    if (!path) return this._state;
    const parts = path.split('.');
    let cursor = this._state;
    for (const part of parts) {
      if (cursor == null) return undefined;
      cursor = cursor[part];
    }
    return cursor;
  }

  /**
   * Обновление значения по пути через точку с уведомлением подписчиков.
   * @param {string} path
   * @param {any} value
   */
  set(path, value) {
    const parts = path.split('.');
    const lastKey = parts.pop();
    let cursor = this._state;

    for (const part of parts) {
      if (cursor[part] == null || typeof cursor[part] !== 'object') {
        cursor[part] = {};
      }
      cursor = cursor[part];
    }

    const prevValue = cursor[lastKey];
    if (Object.is(prevValue, value)) return;

    cursor[lastKey] = value;
    this._notify(path, value, prevValue);
  }

  /**
   * Частичное слияние объекта по указанному пути (например, 'runtime').
   * @param {string} path
   * @param {Record<string, any>} patch
   */
  patch(path, patch) {
    const current = this.get(path);
    if (!current || typeof current !== 'object') {
      throw new Error(`Путь "${path}" не указывает на объект состояния.`);
    }
    for (const [key, val] of Object.entries(patch)) {
      this.set(`${path}.${key}`, val);
    }
  }

  /**
   * Подписка на изменение конкретного пути состояния.
   * @param {string} path
   * @param {(nextVal: any, prevVal: any) => void} callback
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {() => void}
   */
  watch(path, callback, options = {}) {
    if (options.signal?.aborted) return () => {};

    let set = this._watchers.get(path);
    if (!set) {
      set = new Set();
      this._watchers.set(path, set);
    }
    set.add(callback);

    const unsubscribe = () => {
      set.delete(callback);
      if (set.size === 0) {
        this._watchers.delete(path);
      }
    };

    if (options.signal) {
      options.signal.addEventListener('abort', unsubscribe, { once: true });
    }

    return unsubscribe;
  }

  /**
   * Создаёт глубокую копию состояния для контрольных точек (Checkpoints — ТЗ 8).
   */
  snapshot() {
    return structuredClone(this._state);
  }

  /**
   * Восстанавливает состояние из снимка.
   * @param {Object} snapshotData
   */
  restore(snapshotData) {
    this._state = structuredClone(snapshotData);
    this._bus?.emit(CORE_EVENTS.STATE_CHANGED, { path: '*', fullRestore: true });
  }

  _notify(path, nextVal, prevVal) {
    for (const [watchPath, callbacks] of this._watchers.entries()) {
      if (
        watchPath === '*' ||
        watchPath === path ||
        path.startsWith(`${watchPath}.`) ||
        watchPath.startsWith(`${path}.`)
      ) {
        const currentScoped = watchPath === '*' ? this._state : this.get(watchPath);
        for (const cb of Array.from(callbacks)) {
          cb(currentScoped, prevVal);
        }
      }
    }
    this._bus?.emit(CORE_EVENTS.STATE_CHANGED, { path, value: nextVal, prevValue: prevVal });
  }
}
