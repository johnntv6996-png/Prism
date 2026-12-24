/**
 * @fileoverview Опциональная синхронизация резервных копий с приватным GitHub Gist (ТЗ 10, 11).
 * Поддерживает шифрование бэкапа мастер-паролем (AES-GCM 256-bit) перед публикацией.
 * @module sync/github-gist-sync
 */

import { scanForSecretLeaks } from '../security/dlp-scanner.js';
import { computeSha256Hex } from '../storage/asset-pool.js';
import { encryptWithMasterPassword, decryptWithMasterPassword } from '../security/crypto-vault.js';

export async function pushBackupToGitHubGist(options) {
  const {
    githubToken,
    gistId = null,
    backupPackage,
    encryptionPassword = null,
    description = 'PRISM Studio Encrypted Backup',
    fetchImpl = globalThis.fetch.bind(globalThis)
  } = options;

  if (!githubToken) {
    throw new Error('Укажите GitHub Personal Access Token (scope: gist).');
  }

  let payloadToUpload = backupPackage;

  if (encryptionPassword) {
    const encryptedEnvelope = await encryptWithMasterPassword(
      JSON.stringify(backupPackage),
      encryptionPassword
    );
    payloadToUpload = {
      format: 'prism-encrypted-backup-v1',
      encryptedAt: Date.now(),
      envelope: encryptedEnvelope
    };
  } else {
    const leakScan = scanForSecretLeaks(backupPackage);
    if (leakScan.hasLeaks) {
      throw new Error(
        `DLP-блокировка перед отправкой в GitHub Gist: найдены секреты (${leakScan.findings.map((f) => f.type).join(', ')}).`
      );
    }
  }

  const serialized = JSON.stringify(payloadToUpload, null, 2);
  const checksum = await computeSha256Hex(serialized);

  const endpoint = gistId
    ? `https://api.github.com/gists/${encodeURIComponent(gistId)}`
    : 'https://api.github.com/gists';

  const response = await fetchImpl(endpoint, {
    method: gistId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      description,
      public: false,
      files: {
        'prism-backup.json': {
          content: serialized
        }
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Ошибка синхронизации с GitHub Gist: HTTP ${response.status}`);
  }

  const data = await response.json();
  return {
    gistId: data.id,
    htmlUrl: data.html_url,
    updatedAt: data.updated_at,
    encrypted: Boolean(encryptionPassword),
    checksum
  };
}

export async function pullBackupFromGitHubGist(options) {
  const {
    githubToken,
    gistId,
    encryptionPassword = null,
    fetchImpl = globalThis.fetch.bind(globalThis)
  } = options;

  if (!githubToken || !gistId) {
    throw new Error('Для загрузки из GitHub Gist укажите токен и ID Gist.');
  }

  const response = await fetchImpl(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json'
    }
  });

  if (!response.ok) {
    throw new Error(`Ошибка чтения GitHub Gist: HTTP ${response.status}`);
  }

  const data = await response.json();
  const fileEntry = data.files?.['prism-backup.json'];
  if (!fileEntry?.content) {
    throw new Error('Файл prism-backup.json не найден внутри указанного Gist.');
  }

  const parsed = JSON.parse(fileEntry.content);
  if (parsed.format === 'prism-encrypted-backup-v1') {
    if (!encryptionPassword) {
      throw new Error('Бэкап в GitHub Gist зашифрован. Укажите пароль для расшифровки.');
    }
    const decryptedJson = await decryptWithMasterPassword(parsed.envelope, encryptionPassword);
    return JSON.parse(decryptedJson);
  }

  return parsed;
}
