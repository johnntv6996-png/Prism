/**
 * @fileoverview Модульный экспорт и импорт пакетов с SHA-256 и DLP-очисткой (ТЗ 6, 10, 11).
 * @module sync/backup-exporter
 */

import { deepStripSecrets, scanForSecretLeaks } from '../security/dlp-scanner.js';
import { computeSha256Hex } from '../storage/asset-pool.js';

export async function createExportPackage(options) {
  const { scope = 'studio', studio = null, workspace = null, workspaces = [], agent = null } = options || {};
  const rawPayload = {
    ...(studio ? { studio } : {}),
    ...(workspace ? { workspace } : {}),
    ...(workspaces.length > 0 ? { workspaces } : {}),
    ...(agent ? { agent } : {})
  };

  const sanitizedData = deepStripSecrets(rawPayload);
  const serializedData = JSON.stringify(sanitizedData);
  const checksum = await computeSha256Hex(serializedData);

  return {
    format: scope === 'agent' ? 'prism-agent-v1' : 'prism-backup-v1',
    scope,
    exportedAt: new Date().toISOString(),
    checksum,
    data: sanitizedData
  };
}

export const exportWorkspaceOrStudioPackage = createExportPackage;

export async function parseAndVerifyImportPackage(rawJson, currentStudio = null) {
  const pkg = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  if (!pkg || typeof pkg !== 'object' || !pkg.data || !pkg.checksum) {
    throw new Error('Некорректный формат файла резервной копии PRISM.');
  }

  const recomputed = await computeSha256Hex(JSON.stringify(pkg.data));
  if (recomputed !== pkg.checksum) {
    throw new Error(`Ошибка целостности файла (несовпадение SHA-256 checksum): ожидалось ${pkg.checksum}, получено ${recomputed}`);
  }

  const leakCheck = scanForSecretLeaks(pkg.data);
  const cleanData = leakCheck.hasLeaks ? deepStripSecrets(pkg.data) : pkg.data;

  const warnings = [];
  const knownProviderIds = new Set((currentStudio?.providers || []).map((p) => p.id));
  const allAgents = [
    ...(cleanData.agent ? [cleanData.agent] : []),
    ...(cleanData.workspace?.agents || []),
    ...(cleanData.workspaces || []).flatMap((w) => w.agents || [])
  ];

  for (const ag of allAgents) {
    if (ag.providerId && ag.providerId !== 'mock' && !knownProviderIds.has(ag.providerId)) {
      warnings.push(`Провайдер "${ag.providerId}" не найден в текущей Студии — потребуется переназначить модель.`);
    }
  }

  return {
    valid: true,
    scope: pkg.scope,
    warnings,
    data: cleanData
  };
}

export const importBackupPackage = parseAndVerifyImportPackage;

export function validateImportedAgentPackage(pkg, currentStudio = null) {
  const agent = pkg?.data?.agent || pkg?.agent || pkg;
  const knownProviders = new Set((currentStudio?.providers || []).map((p) => p.id));
  const providerFound = !agent.providerId || agent.providerId === 'mock' || knownProviders.has(agent.providerId);
  return {
    valid: Boolean(agent && agent.id),
    providerFound,
    warnings: providerFound ? [] : [`Провайдер "${agent.providerId}" не найден в текущей Студии.`]
  };
}
