/**
 * @fileoverview Базовые константы, контракты и типы микроядра PRISM v1.0 (ТЗ 3.0).
 * @module core/types
 */

export const CORE_API_VERSION = '1.0';
export const USER_ID = 'user';

/**
 * Состояния ядра и очереди выполнения (ТЗ 4).
 */
export const KERNEL_STATUS = Object.freeze({
  IDLE: 'Idle',
  RUNNING: 'Running',
  PAUSED: 'Paused',
  STEPPING: 'Stepping',
  ABORTING: 'Aborting',
  COMPLETED: 'Completed',
  HALTED: 'Halted'
});

/**
 * Состояния отдельного узла-агента (ТЗ 4).
 */
export const AGENT_STATUS = Object.freeze({
  STANDBY: 'Standby',
  QUEUED: 'Queued',
  PREPARING_CONTEXT: 'Preparing Context',
  STREAMING: 'Streaming',
  POST_PROCESSING: 'Post-Processing',
  DONE: 'Done',
  ERROR: 'Error'
});

/**
 * Состояния сетевого транспорта и Cloudflare Worker (ТЗ 4).
 */
export const TRANSPORT_STATUS = Object.freeze({
  DIRECT: 'Direct',
  WORKER_ACTIVE: 'Worker Active',
  RETRYING: 'Retrying',
  OFFLINE_OR_CORS: 'Offline / CORS Blocked'
});

/**
 * Типы изолированных шин сообщений внутри комнаты (ТЗ 1, 5).
 */
export const BUS_TYPE = Object.freeze({
  PUBLIC: 'public',
  INTERNAL: 'internal',
  DIRECT: 'direct'
});

/**
 * Системные события шины Core Kernel.
 */
export const CORE_EVENTS = Object.freeze({
  STATE_CHANGED: 'core:state:changed',
  COMMAND_EXECUTED: 'core:command:executed',
  COMMAND_UNDONE: 'core:command:undone',
  COMMAND_REDONE: 'core:command:redone',
  MODULE_REGISTERED: 'core:module:registered',
  MODULE_UNREGISTERED: 'core:module:unregistered',
  MODULE_ERROR: 'core:module:error',
  MODE_CHANGED: 'ui:mode:changed',
  TRANSPORT_ACTION: 'transport:action'
});

/**
 * @typedef {Object} PrismModuleDefinition
 * @property {string} id - Уникальный идентификатор плагина.
 * @property {string} name - Отображаемое имя модуля.
 * @property {string} coreApiVersion - Требуемая версия Core API (например, '1.0').
 * @property {'panel'|'driver'|'parser'|'service'} kind - Категория модуля.
 * @property {'primary'|'secondary'|'inspector'|'console'|'floating'|'modal'} [slot] - Целевой слот UI.
 * @property {boolean} [proOnly] - Скрывать ли модуль в Simple Mode.
 * @property {string} [icon] - Символ или иконка для Activity Bar.
 * @property {(ctx: Object) => (void|Promise<void>)} [init] - Инициализация плагина.
 * @property {(container: HTMLElement, ctx: Object, signal: AbortSignal) => (void|Promise<void>)} [mount] - Монтирование UI.
 * @property {(ctx: Object) => void} [render] - Обновление UI при смене состояния.
 * @property {() => void} [unmount] - Очистка ресурсов при размонтировании.
 */
