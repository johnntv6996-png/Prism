/**
 * @fileoverview Панель управления провайдерами, сейфом ключей (Web Crypto Vault) и резервным копированием (ТЗ 7, 10, 11).
 * @module ui/panels/vault-panel
 */

import { exportWorkspaceOrStudioPackage, importBackupPackage } from '../../sync/backup-exporter.js';
import { pushBackupToGitHubGist } from '../../sync/github-gist-sync.js';

export function mountVaultPanel({ container, store, studioRepo, workspaceRepo, vault, networkClient, signal }) {
  if (!container) return () => {};

  const render = () => {
    const studio = store.get('studio') || {};
    const providers = studio.providers || [];
    const isEncrypted = vault.isEncryptedMode();
    const isUnlocked = vault.isUnlocked();

    container.innerHTML = `
      <div class="panel-section">
        <h4 style="margin:0 0 8px;">Web Crypto Vault (Сейф API-ключей)</h4>
        <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px;">
          Режим: <strong>${isEncrypted ? 'Pro (AES-GCM 256-bit + PBKDF2)' : 'Simple (Локальное хранилище)'}</strong> ·
          Статус: <strong>${isUnlocked ? 'Разблокирован (в RAM вкладки)' : 'Заблокирован'}</strong>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <input type="password" id="vp-master-pwd" placeholder="Мастер-пароль (для шифрования / разблокировки)" style="flex:1 1 180px;" />
          <button type="button" class="btn-primary" id="vp-enable-enc">Включить AES-256 / Unlock</button>
          <button type="button" class="btn-secondary" id="vp-lock">Lock</button>
          <button type="button" class="btn-danger" id="vp-panic-wipe">Panic Wipe</button>
        </div>
      </div>

      <div class="panel-section">
        <h4 style="margin:0 0 8px;">Подключённые провайдеры и API-ключи</h4>
        <div id="vp-providers-list" style="margin-bottom:10px;"></div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
          <input type="text" id="vp-prov-name" placeholder="Название (например, OpenAI / Gemini)" />
          <select id="vp-prov-protocol">
            <option value="openai-compatible">OpenAI-Compatible</option>
            <option value="gemini-native">Google Gemini Native</option>
            <option value="anthropic-messages">Anthropic Messages</option>
            <option value="custom-rest">Custom REST / SSE</option>
            <option value="mock">Mock Simulator (Без ключа)</option>
          </select>
        </div>
        <input type="text" id="vp-prov-url" placeholder="Base URL (например, https://api.openai.com/v1)" style="margin-bottom:6px;" />
        <input type="password" id="vp-prov-key" placeholder="API-ключ (сохраняется строго в Vault)" style="margin-bottom:6px;" />
        <input type="text" id="vp-prov-worker" placeholder="Cloudflare Worker URL (опционально для обхода CORS)" style="margin-bottom:6px;" />
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn-primary" id="vp-add-prov">Сохранить провайдера</button>
          <button type="button" class="btn-secondary" id="vp-test-prov">Проверить сеть и ключ (Ping)</button>
        </div>
        <div id="vp-ping-result" style="font-size:12px;margin-top:6px;color:var(--text-secondary);"></div>
      </div>

      <div class="panel-section">
        <h4 style="margin:0 0 8px;">Резервное копирование и GitHub Gist</h4>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <button type="button" class="btn-secondary" id="vp-export-json">Экспорт Студии (.json)</button>
          <label class="btn-secondary" style="cursor:pointer;">
            Импорт (.json)
            <input type="file" id="vp-import-json" accept=".json" hidden />
          </label>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <input type="password" id="vp-gist-token" placeholder="GitHub Token (scope: gist)" style="flex:1 1 140px;" />
          <input type="password" id="vp-gist-pwd" placeholder="Пароль шифрования бэкапа" style="flex:1 1 140px;" />
          <button type="button" class="btn-secondary" id="vp-gist-push">Бэкап в Gist</button>
        </div>
        <div id="vp-backup-status" style="font-size:12px;margin-top:6px;color:var(--text-secondary);"></div>
      </div>
    `;

    const listEl = container.querySelector('#vp-providers-list');
    if (providers.length === 0) {
      listEl.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Активен встроенный Mock Simulator. Добавьте провайдера ниже.</div>';
    } else {
      listEl.innerHTML = providers
        .map((p) => {
          const masked = vault.getMaskedSecret(`provider:${p.id}`) || 'не задан';
          return `
            <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="font-size:12px;">
                <strong>${p.name}</strong> (${p.protocol}) · ключ: <code>${masked}</code>
              </div>
              <button type="button" class="btn-danger" data-del-prov="${p.id}" style="height:24px;padding:0 8px;">✕</button>
            </div>
          `;
        })
        .join('');

      listEl.querySelectorAll('[data-del-prov]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const pid = btn.dataset.delProv;
          await vault.deleteSecret(`provider:${pid}`);
          const nextProviders = (store.get('studio')?.providers || []).filter((item) => item.id !== pid);
          const updatedStudio = await studioRepo.saveStudio({ providers: nextProviders });
          store.set('studio', updatedStudio);
          render();
        });
      });
    }

    // Управление Vault
    container.querySelector('#vp-enable-enc').addEventListener('click', async () => {
      const pwd = container.querySelector('#vp-master-pwd').value;
      if (!pwd) return;
      if (!vault.isEncryptedMode()) {
        await vault.enableMasterPassword(pwd);
      } else {
        await vault.unlock(pwd);
      }
      render();
    });

    container.querySelector('#vp-lock').addEventListener('click', () => {
      vault.lock();
      render();
    });

    container.querySelector('#vp-panic-wipe').addEventListener('click', async () => {
      await vault.panicWipe();
      render();
    });

    // Добавление провайдера и сохранение ключа в Vault (D-06)
    container.querySelector('#vp-add-prov').addEventListener('click', async () => {
      const name = container.querySelector('#vp-prov-name').value.trim() || 'Custom Provider';
      const protocol = container.querySelector('#vp-prov-protocol').value;
      const baseUrl = container.querySelector('#vp-prov-url').value.trim();
      const apiKey = container.querySelector('#vp-prov-key').value.trim();
      const workerUrl = container.querySelector('#vp-prov-worker').value.trim();

      const id = `prov-${Date.now().toString(36)}`;
      if (apiKey) {
        await vault.setSecret(`provider:${id}`, apiKey);
      }

      const newProvider = {
        id,
        name,
        protocol,
        baseUrl,
        workerUrl,
        transportMode: workerUrl ? 'worker' : 'direct',
        secretIds: apiKey ? [`provider:${id}`] : []
      };

      const nextProviders = [...(store.get('studio')?.providers || []), newProvider];
      const updatedStudio = await studioRepo.saveStudio({ providers: nextProviders });
      store.set('studio', updatedStudio);
      render();
    });

    // Ping / CORS / Auth диагностика
    container.querySelector('#vp-test-prov').addEventListener('click', async () => {
      const pingOut = container.querySelector('#vp-ping-result');
      pingOut.textContent = 'Проверка подключения...';
      const testProv = {
        id: 'probe',
        protocol: container.querySelector('#vp-prov-protocol').value,
        baseUrl: container.querySelector('#vp-prov-url').value.trim(),
        workerUrl: container.querySelector('#vp-prov-worker').value.trim(),
        transportMode: container.querySelector('#vp-prov-worker').value.trim() ? 'worker' : 'direct',
        apiKey: container.querySelector('#vp-prov-key').value.trim()
      };
      const res = await networkClient.testConnection(testProv);
      pingOut.textContent = res.ok ? `✓ ${res.message} (${res.latencyMs} мс)` : `✕ ${res.message}`;
    });

    // Экспорт / Импорт / GitHub Gist
    container.querySelector('#vp-export-json').addEventListener('click', async () => {
      const allRooms = await workspaceRepo.list();
      const pkg = await exportWorkspaceOrStudioPackage({
        scope: 'studio',
        studio: store.get('studio'),
        workspaces: allRooms
      });
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `prism-studio-backup-${Date.now()}.json`;
      a.click();
    });

    container.querySelector('#vp-import-json').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const statusEl = container.querySelector('#vp-backup-status');
      try {
        const text = await file.text();
        const imported = await importBackupPackage(text, store.get('studio'));
        if (imported.data.studio) {
          const saved = await studioRepo.saveStudio(imported.data.studio);
          store.set('studio', saved);
        }
        for (const ws of imported.data.workspaces || []) {
          await workspaceRepo.save(ws);
        }
        statusEl.textContent = `✓ Импорт выполнен. Предупреждений: ${imported.warnings.length}`;
        render();
      } catch (err) {
        statusEl.textContent = `✕ Ошибка импорта: ${err.message}`;
      }
    });

    container.querySelector('#vp-gist-push').addEventListener('click', async () => {
      const statusEl = container.querySelector('#vp-backup-status');
      const token = container.querySelector('#vp-gist-token').value.trim();
      const pwd = container.querySelector('#vp-gist-pwd').value.trim();
      try {
        statusEl.textContent = 'Отправка в GitHub Gist...';
        const allRooms = await workspaceRepo.list();
        const pkg = await exportWorkspaceOrStudioPackage({
          scope: 'studio',
          studio: store.get('studio'),
          workspaces: allRooms
        });
        const res = await pushBackupToGitHubGist({
          githubToken: token,
          backupPackage: pkg,
          encryptionPassword: pwd || null
        });
        statusEl.textContent = `✓ Бэкап загружен в Gist (${res.gistId}), шифрование: ${res.encrypted ? 'AES-256' : 'нет'}`;
      } catch (err) {
        statusEl.textContent = `✕ ${err.message}`;
      }
    });
  };

  render();
  const cleanup = () => {};
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}
