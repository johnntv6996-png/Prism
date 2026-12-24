/**
 * @fileoverview Базовые типы, константы состояний и контракты микроядра PRISM (ТЗ 1, 3, 4, 13).
 * @module core/types
 */

export const CORE_API_VERSION = '1.0';
export const USER_ID = 'user';

export const KERNEL_STATUS = Object.freeze({
  IDLE: 'Idle',
  RUNNING: 'Running',
  PAUSED: 'Paused',
  STEPPING: 'Stepping',
  ABORTING: 'Aborting',
  COMPLETED: 'Completed',
  HALTED: 'Halted'
});

export const CORE_STATUS = KERNEL_STATUS;

export const AGENT_STATUS = Object.freeze({
  STANDBY: 'Standby',
  QUEUED: 'Queued',
  PREPARING_CONTEXT: 'Preparing Context',
  STREAMING: 'Streaming',
  POST_PROCESSING: 'Post-Processing',
  DONE: 'Done',
  ERROR: 'Error'
});

export const TRANSPORT_STATUS = Object.freeze({
  DIRECT: 'Direct',
  WORKER_ACTIVE: 'Worker Active',
  RETRYING: 'Retrying',
  OFFLINE_OR_CORS: 'Offline / CORS Blocked'
});

export const BUS_TYPE = Object.freeze({
  PUBLIC: 'public',
  INTERNAL: 'internal',
  DIRECT: 'direct'
});

export const MODULE_STATUS = Object.freeze({
  REGISTERED: 'registered',
  ACTIVE: 'active',
  ERROR: 'error'
});

export const CORE_EVENTS = Object.freeze({
  STATE_CHANGED: 'state:changed',
  COMMAND_EXECUTED: 'command:executed',
  COMMAND_UNDONE: 'command:undone',
  COMMAND_REDONE: 'command:redone',
  MODULE_REGISTERED: 'module:registered',
  MODULE_ERROR: 'module:error',
  TRANSPORT_STATUS_CHANGED: 'transport:status',
  QUEUE_STARTED: 'queue:started',
  QUEUE_STEP: 'queue:step',
  QUEUE_PAUSED: 'queue:paused',
  QUEUE_COMPLETED: 'queue:completed',
  QUEUE_ABORTED: 'queue:aborted',
  QUEUE_HALTED: 'queue:halted',
  NETWORK_RAW_EVENT: 'network:raw'
});
