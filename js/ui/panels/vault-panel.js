/**
 * @fileoverview Панель управления провайдерами, сейфом ключей Web Crypto Vault и бэкапами (ТЗ 7, 10, 11).
 * @module ui/panels/vault-panel
 */

import { escapeHtml } from '../../security/sanitizer.js';
import { createExportPackage } from '../../sync/backup-exporter.js';

export const VaultPanel = {
  id: 'panel.vault',
  name: 'Провайдеры, Сейф и Бэкап',
  kind: 'panel',
  mode: 'all',
  icon: 'VL',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store, vault, networkClient } = ctx;
    let feedback = '';

    const render = () => {
      const providers = store.get('studio.providers') || [];
      const maskedKeys = vault ? vault.listMaskedSecrets() : [];
      const isLocked = vault?.isLocked;

      container.innerHTML = `
        <div class="panel-section" style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Сейф ключей (Web Crypto Vault)</strong>
            <span class="status-badge" data-status="${isLocked ? 'Error' : 'Done'}">${
              isLocked ? 'Заблокирован' : vault?.isEncryptedMode ? 'AES-GCM 256' : 'Simple Mode'
            }</span>
          </div>

          ${
            isLocked
              ? `
            <div style="display:flex;gap:6px;">
              <input type="password" id="vault-unlock-pass" placeholder="Мастер-пароль для разблокировки в RAM" />
              <button type="button" class="btn-primary" id="vault-unlock-btn">Открыть</button>
            </div>
          `
              : `
            <div style="display:flex;gap:6px;">
              <input type="text" id="vault-key-id" placeholder="ID ключа (напр. openai-main)" />
              <input type="password" id="vault-key-val" placeholder="sk-... / AIza..." />
              <button type="button" class="btn-primary" id="vault-save-key">+</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-secondary" id="vault-encrypt-btn">Задать мастер-пароль</button>
              <button type="button" class="btn-danger" id="vault-panic-btn" title="Экстренная очистка всех ключей (ТЗ 11)">Panic Wipe</button>
            </div>
          `
          }

          <div style="display:flex;flex-direction:column;gap:4px;">
            ${maskedKeys
              .map(
                (k) => `
              <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 8px;background:var(--bg-surface-2);border-radius:var(--radius-sm);">
                <span><code>${escapeHtml(k.id)}</code>: ${escapeHtml(k.masked)}</span>
                <button type="button" class="btn-icon" data-vault-del="${escapeHtml(k.id)}">✕</button>
              </div>
            `
              )
              .join('')}
          </div>
          ${feedback ? `<div style="font-size:12px;color:var(--accent-primary);">${escapeHtml(feedback)}</div>` : ''}
        </div>

        <div class="panel-section" style="display:flex;flex-direction:column;gap:8px;">
          <strong>Подключённые провайдеры (${providers.length})</strong>
          <select id="prov-protocol">
            <option value="openai">OpenAI-Compatible</option>
            <option value="gemini">Google Gemini Native</option>
            <option value="anthropic">Anthropic Messages</option>
            <option value="custom">Custom REST/SSE</option>
          </select>
          <input type="text" id="prov-name" placeholder="Название (напр. OpenAI / OpenRouter)" />
          <input type="text" id="prov-url" placeholder="Base URL (напр. https://api.openai.com/v1)" />
          <input type="text" id="prov-key-ref" placeholder="ID ключа из Сейфа (напр. openai-main)" />
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-primary" id="prov-add-btn">Добавить провайдер</button>
            <button type="button" class="btn-secondary" id="prov-ping-btn">Проверить Ping/CORS</button>
          </div>
        </div>

        <div class="panel-section" style="display:flex;flex-direction:column;gap:6px;">
          <strong>Экспорт и резервное копирование</strong>
          <button type="button" class="btn-secondary" id="export-studio-json">Скачать бэкап Студии (.json + SHA-256)</button>
        </div>
      `;

      container.querySelector('#vault-save-key')?.addEventListener('click', async () => {
        const id = container.querySelector('#vault-key-id')?.value.trim();
        const val = container.querySelector('#vault-key-val')?.value.trim();
        if (!id || !val || !vault) return;
        await vault.setSecret(id, val);
        feedback = `Ключ "${id}" сохранён в Сейф.`;
        render();
      });

      container.querySelector('#vault-unlock-btn')?.addEventListener('click', async () => {
        const pass = container.querySelector('#vault-unlock-pass')?.value;
        try {
          await vault.unlock(pass);
          feedback = 'Сейф разблокирован в RAM текущей вкладки.';
        } catch (err) {
          feedback = err.message;
        }
        render();
      });

      container.querySelector('#vault-encrypt-btn')?.addEventListener('click', async () => {
        const pass = window.prompt('Введите новый мастер-пароль (минимум 6 символов):');
        if (!pass) return;
        try {
          await vault.enableMasterPassword(pass);
          feedback = 'Включено шифрование AES-GCM 256-bit.';
        } catch (err) {
          feedback = err.message;
        }
        render();
      });

      container.querySelector('#vault-panic-btn')?.addEventListener('click', async () => {
        if (!window.confirm('Удалить все API-ключи из памяти и IndexedDB безвозвратно?')) return;
        await vault.panicWipe();
        feedback = 'Выполнен экстренный сброс Panic Wipe.';
        render();
      });

      container.querySelectorAll('[data-vault-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-vault-del');
          await vault.deleteSecret(id);
          render();
        });
      });

      container.querySelector('#prov-add-btn')?.addEventListener('click', () => {
        const protocol = container.querySelector('#prov-protocol')?.value || 'openai';
        const name = container.querySelector('#prov-name')?.value.trim() || `${protocol.toUpperCase()} Provider`;
        const baseUrl = container.querySelector('#prov-url')?.value.trim() || '';
        const keyRef = container.querySelector('#prov-key-ref')?.value.trim() || '';

        const next = [
          ...(store.get('studio.providers') || []),
          {
            id: `prov-${Date.now()}`,
            name,
            protocol,
            baseUrl,
            keyIds: keyRef ? [keyRef] : [],
            models: ['gpt-4o-mini', 'gemini-2.5-flash', 'claude-3-7-sonnet']
          }
        ];
        store.set('studio.providers', next);
        feedback = `Провайдер "${name}" добавлен.`;
        render();
      });

      container.querySelector('#prov-ping-btn')?.addEventListener('click', async () => {
        const protocol = container.querySelector('#prov-protocol')?.value || 'openai';
        const baseUrl = container.querySelector('#prov-url')?.value.trim() || '';
        const keyRef = container.querySelector('#prov-key-ref')?.value.trim() || '';
        if (!networkClient) return;
        feedback = 'Проверка подключения (Ping/CORS/Auth)...';
        render();
        const res = await networkClient.testConnection({
          id: 'ping-test',
          protocol,
          baseUrl,
          keyIds: keyRef ? [keyRef] : []
        });
        feedback = `${res.message} (${res.latencyMs} мс)`;
        render();
      });

      container.querySelector('#export-studio-json')?.addEventListener('click', async () => {
        try {
          const pkg = await createExportPackage({
            scope: 'studio',
            studio: store.get('studio'),
            workspace: store.get('workspace')
          });
          const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `prism-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
          feedback = 'Резервная копия успешно сформирована и проверена DLP-сканером.';
        } catch (err) {
          feedback = err.message;
        }
        render();
      });
    };

    store.watch('studio.providers', render, { signal });
    render();
  }
};
