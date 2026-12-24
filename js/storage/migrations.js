/**
 * @fileoverview Последовательные идемпотентные миграции схемы с созданием снимка отката recovery_slot (ТЗ 10).
 * @module storage/migrations
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';

export const CURRENT_DATA_SCHEMA_VERSION = 2;

export const DATA_MIGRATIONS = [
  {
    version: 1,
    description: 'Базовая инициализация схемы Studio и Workspaces',
    async up(adapter) {
      const studio = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main');
      if (!studio) {
        await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, {
          id: 'main',
          schemaVersion: 1,
          mode: 'simple',
          theme: 'dark-studio',
          density: 'comfortable',
          providers: [],
          egressAllowlist: [],
          workerPresets: []
        });
      }
    }
  },
  {
    version: 2,
    description: 'Добавление настроек напоминаний о резервном копировании',
    async up(adapter) {
      const studio = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main');
      if (studio && (studio.schemaVersion || 1) < 2) {
        studio.backupReminderHours = studio.backupReminderHours ?? 24;
        studio.lastBackupAt = studio.lastBackupAt ?? null;
        studio.schemaVersion = 2;
        await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, studio);
      }
    }
  }
];

export async function runSafeMigration(adapter, targetVersion = CURRENT_DATA_SCHEMA_VERSION) {
  const studio = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main');
  const currentVersion = Number(studio?.schemaVersion ?? 0);

  if (currentVersion >= targetVersion) {
    return { migrated: false, version: currentVersion };
  }

  const allWorkspaces = await adapter.getAll(STORAGE_DOMAINS.WORKSPACES);
  await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, {
    id: 'recovery_slot',
    createdAt: Date.now(),
    previousVersion: currentVersion,
    studioSnapshot: studio || null,
    workspacesSnapshot: allWorkspaces
  });

  for (const step of DATA_MIGRATIONS) {
    if (step.version > currentVersion && step.version <= targetVersion) {
      await step.up(adapter);
    }
  }

  const updatedStudio = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main');
  if (updatedStudio) {
    updatedStudio.schemaVersion = targetVersion;
    await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, updatedStudio);
  }

  return { migrated: true, fromVersion: currentVersion, version: targetVersion };
}

export const runIdbMigrations = runSafeMigration;

export async function restoreFromRecoverySlot(adapter) {
  const recovery = await adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'recovery_slot');
  if (!recovery) {
    throw new Error('Снимок отката recovery_slot не найден.');
  }

  if (recovery.studioSnapshot) {
    await adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, recovery.studioSnapshot);
  }

  await adapter.clear(STORAGE_DOMAINS.WORKSPACES);
  for (const ws of recovery.workspacesSnapshot || []) {
    await adapter.put(STORAGE_DOMAINS.WORKSPACES, ws);
  }

  return { restoredVersion: recovery.previousVersion };
}
