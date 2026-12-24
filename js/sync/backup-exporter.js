/**
 * @fileoverview Модульный экспорт и импорт (.json) с контрольной суммой SHA-256 checksum,
 * DLP-проверкой утечек секретов и поддержкой пакетов агентов (.prism-agent — ТЗ 6, 10, 11).
 * @module sync/backup-exporter
 */

import { computeSha256Hex } from '../storage/asset-pool.js';
import { CURRENT_DATA_SCHEMA_VERSION } from '../storage/migrations.js';
import { redactSecretsDeep, scanForSecretLeaks } from '../security/dlp-scanner.js';

/**
 * Создаёт модульный пакет экспорта (вся Студия, отдельная Комната или пресеты агентов)
 * с обязательной очисткой секретов Vault, DLP-проверкой и контрольной суммой SHA-256 (ТЗ 10, 11).
 * @param {{
 *   scope: 'studio'|'room'|'presets'|'agent',
 *   studio?: Object,
 *   workspace?: Object,
 *   agent?: Object,
 *   strictDlp?: boolean
 * }} options
 */
export async function createExportPackage(options) {
  const { scope = 'studio', studio, workspace, agent, strictDlp = true } = options;

  let rawPayload = {};
  if (scope === 'studio') {
    rawPayload = {
      studio: studio ? structuredClone(studio) : null,
      workspace: workspace ? structuredClone(workspace) : null
    };
  } else if (scope === 'room') {
    rawPayload = {
      workspace: workspace ? structuredClone(workspace) : null
    };
  } else if (scope === 'presets') {
    rawPayload = {
      workerPresets: studio?.workerPresets ? structuredClone(studio.workerPresets) : [],
      promptTemplates: studio?.promptTemplates ? structuredClone(studio.promptTemplates) : []
    };
  } else if (scope === 'agent') {
    rawPayload = {
      agent: agent ? structuredClone(agent) : null
    };
  } else {
    throw new Error(`Неподдерживаемый режим экспорта: "${scope}".`);
  }

  // Гарантируем, что таблица vault_secrets и ключи не попадут в обычный экспорт (ТЗ 10)
  const sanitizedPayload = redactSecretsDeep(rawPayload);

  if (strictDlp) {
    const leakReport = scanForSecretLeaks(sanitizedPayload);
    if (!leakReport.clean) {
      throw new Error(
        `DLP-сканер заблокировал экспорт: обнаружены потенциальные секреты (${leakReport.findings
          .map((f) => f.type)
          .join(', ')}).`
      );
    }
  }

  const canonicalJson = JSON.stringify(sanitizedPayload);
  const checksum = await computeSha256Hex(canonicalJson);

  return {
    format: scope === 'agent' ? 'prism-agent-v1' : 'prism-backup-v1',
    schemaVersion: CURRENT_DATA_SCHEMA_VERSION,
    scope,
    exportedAt: new Date().toISOString(),
    checksum,
    payload: sanitizedPayload
  };
}

/**
 * Проверяет целостность импортируемого JSON-пакета по контрольной сумме SHA-256 (ТЗ 10).
 * @param {string|Object} rawInput
 */
export async function parseAndVerifyImportPackage(rawInput) {
  const pkg = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;

  if (!pkg || typeof pkg !== 'object' || !pkg.payload || !pkg.checksum) {
    throw new Error('Повреждённый формат файла: отсутствуют поля payload или checksum.');
  }

  const actualChecksum = await computeSha256Hex(JSON.stringify(pkg.payload));
  if (actualChecksum !== pkg.checksum) {
    throw new Error(
      `Ошибка целостности файла (несовпадение SHA-256 checksum): ожидалось ${pkg.checksum.slice(
        0,
        12
      )}..., получено ${actualChecksum.slice(0, 12)}...`
    );
  }

  return pkg;
}

/**
 * Валидация пакета агента (.prism-agent) с проверкой ссылок на провайдеры (ТЗ 6).
 * @param {Object} agentPkg
 * @param {Array<{ id: string, models?: string[] }>} availableProviders
 */
export function validateImportedAgentPackage(agentPkg, availableProviders = []) {
  const agent = agentPkg?.payload?.agent || agentPkg;
  if (!agent || !agent.id || !agent.name) {
    throw new Error('Некорректный пакет .prism-agent: отсутствуют обязательные поля агента.');
  }

  const provider = availableProviders.find((p) => p.id === agent.providerId);
  const warnings = [];
  if (!provider) {
    warnings.push(
      `Провайдер "${agent.providerId}" не найден в текущей Студии — потребуется переназначить модель.`
    );
  }

  return {
    agent,
    providerFound: Boolean(provider),
    warnings
  };
}
