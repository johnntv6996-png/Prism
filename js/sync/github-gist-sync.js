/**
 * @fileoverview Облачный бэкап в приватный GitHub Gist / Private Repo по персональному токену
 * с обязательным DLP-сканированием перед отправкой (ТЗ 3, 10, 11, 15).
 * @module sync/github-gist-sync
 */

import { scanForSecretLeaks } from '../security/dlp-scanner.js';
import { createExportPackage, parseAndVerifyImportPackage } from './backup-exporter.js';

const GITHUB_API_BASE = 'https://api.github.com';
const GIST_FILENAME = 'prism-studio-backup.json';

export class GitHubGistSync {
  /**
   * @param {{ fetchImpl?: typeof fetch }} [options]
   */
  constructor(options = {}) {
    this._fetch = options.fetchImpl || globalThis.fetch.bind(globalThis);
  }

  /**
   * Публикует или обновляет приватный GitHub Gist с резервной копией Студии/Комнаты (ТЗ 10, 11).
   * @param {{
   *   githubToken: string,
   *   gistId?: string,
   *   studio?: Object,
   *   workspace?: Object,
   *   description?: string
   * }} options
   */
  async pushBackup(options) {
    const {
      githubToken,
      gistId = '',
      studio,
      workspace,
      description = 'PRISM v1.0 Encrypted/Sanitized Backup'
    } = options;

    if (!githubToken || !String(githubToken).trim()) {
      throw new Error('Для синхронизации с GitHub Gist укажите персональный токен (PAT с правом gist).');
    }

    const pkg = await createExportPackage({
      scope: 'studio',
      studio,
      workspace,
      strictDlp: true
    });

    const contentStr = JSON.stringify(pkg, null, 2);

    // Повторная проверка перед отправкой в сеть (ТЗ 11)
    const dlp = scanForSecretLeaks(contentStr);
    if (!dlp.clean) {
      throw new Error('Публикация в GitHub Gist отменена DLP-сканером: обнаружены незамаскированные ключи.');
    }

    const method = gistId ? 'PATCH' : 'POST';
    const url = gistId
      ? `${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}`
      : `${GITHUB_API_BASE}/gists`;

    const response = await this._fetch(url, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubToken.trim()}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify({
        description,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: contentStr
          }
        }
      })
    });

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Ошибка GitHub Gist API (HTTP ${response.status}): ${json.message || response.statusText}`);
    }

    return {
      ok: true,
      gistId: json.id,
      htmlUrl: json.html_url,
      updatedAt: json.updated_at || new Date().toISOString(),
      checksum: pkg.checksum
    };
  }

  /**
   * Загружает и проверяет резервную копию из приватного GitHub Gist.
   * @param {{ githubToken: string, gistId: string }} options
   */
  async pullBackup(options) {
    const { githubToken, gistId } = options;
    if (!githubToken || !gistId) {
      throw new Error('Укажите GitHub Token и Gist ID для загрузки бэкапа.');
    }

    const response = await this._fetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId.trim())}`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubToken.trim()}`,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Ошибка загрузки Gist (HTTP ${response.status}): ${json.message || response.statusText}`);
    }

    const fileEntry = json.files?.[GIST_FILENAME] || Object.values(json.files || {})[0];
    if (!fileEntry?.content) {
      throw new Error('В указанном GitHub Gist не найден файл бэкапа PRISM.');
    }

    const verifiedPkg = await parseAndVerifyImportPackage(fileEntry.content);
    return {
      ok: true,
      gistId: json.id,
      updatedAt: json.updated_at,
      package: verifiedPkg
    };
  }
}
