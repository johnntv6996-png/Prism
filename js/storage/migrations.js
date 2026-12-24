/**
 * @fileoverview Последовательные идемпотентные миграции схемы данных с автоснимком отката (recovery_slot — ТЗ 10).
 * @module storage/migrations
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';

export const CURRENT_DATA_SCHEMA_VERSION = 1;

/**
 * Список последовательных миграций данных Студии и Комнат.
 * @type {Array<{ version: number, description: string, up: (bundle: Object) => Object }>}
 */
export const DATA_MIGRATIONS = [
  {
    version: 1,
    description: 'Инициализация Production Baseline 3.0 (разделение Studio и Rooms, Prompt Rack)',
    up(bundle) {
      const next = structuredClone(bundle || {});
      next.schemaVersion = 1;
      next.studio = next.studio || {
        mode: 'simple',
        theme: 'dark-studio',
        density: 'comfortable',
        providers: [],
        workerPresets: [],
        promptTemplates: []
      };
      next.workspaces = Array.isArray(next.workspaces) ? next.workspaces : [];
      return next;
    }
  }
];

/**
 * Выполняет безопасную миграцию с предварительным сохранением снимка отката в recovery_slot (ТЗ 10).
 * @param {import('./idb-adapter.js').IdbAdapter} adapter
 * @param {Object} rawBundle
 * @param {number} [targetVersion]
 */
export async function runSafeMigration(adapter, rawBundle, targetVersion = CURRENT_DATA_SCHEMA_VERSION) {
  const startVersion = Number(rawBundle?.schemaVersion || 0);
  if (startVersion >= targetVersion) {
    return { migrated: false, data: rawBundle };
  }

  // Создаём снимок отката перед изменением схемы (ТЗ 10)
  await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, {
    id: 'recovery_slot',
    savedAt: Date.now(),
    fromVersion: startVersion,
    toVersion: targetVersion,
    snapshot: structuredClone(rawBundle)
  });

  let current = structuredClone(rawBundle || {});
  for (const step of DATA_MIGRATIONS) {
    if (step.version > startVersion && step.version <= targetVersion) {
      current = step.up(current);
      current.schemaVersion = step.version;
    }
  }

  return { migrated: true, data: current };
}

/**
 * Восстанавливает данные из последнего снимка recovery_slot.
 * @param {import('./idb-adapter.js').IdbAdapter} adapter
 */
export async function restoreFromRecoverySlot(adapter) {
  const slot = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'recovery_slot');
  if (!slot?.snapshot) {
    return null;
  }
  return structuredClone(slot.snapshot);
}
