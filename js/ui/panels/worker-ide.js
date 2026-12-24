/**
 * @fileoverview Встроенная студия Cloudflare Worker (Worker IDE Panel — ТЗ 7).
 * Генерация JS-скрипта с CORS под GitHub Pages, Rate Limiter, кэшированием, проверкой синтаксиса,
 * копированием в 1 клик и прямым деплоем через Cloudflare API.
 * @module ui/panels/worker-ide
 */

import {
  deployCloudflareWorkerViaProxy,
  generateCloudflareWorkerScript,
  validateWorkerJsSyntax
} from '../../adapters/worker-generator.js';
import { escapeHtml } from '../../security/sanitizer.js';

export const WorkerIdePanel = {
  id: 'panel.workerIde',
  name: 'Cloudflare Worker IDE',
  kind: 'panel',
  mode: 'pro',
  icon: 'WK',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store } = ctx;
    let config = {
      allowedOrigin: typeof location !== 'undefined' ? location.origin : 'https://username.github.io',
      enableRateLimit: true,
      maxRequestsPerMinute: 60,
      enableCache: false,
      enableRetry: true
    };
    let code = generateCloudflareWorkerScript(config);
    let statusMsg = '';

    const render = () => {
      const syntax = validateWorkerJsSyntax(code);

      container.innerHTML = `
        <div class="panel-section" style="display:flex;flex-direction:column;gap:8px;">
          <strong>Конструктор Cloudflare Worker Proxy</strong>
          <label>
            <span style="font-size:11px;color:var(--text-secondary);">Разрешённый домен CORS (GitHub Pages)</span>
            <input type="text" id="wk-origin" value="${escapeHtml(config.allowedOrigin)}" />
          </label>
          <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12px;">
            <label style="display:flex;align-items:center;gap:4px;">
              <input type="checkbox" id="wk-ratelimit" ${config.enableRateLimit ? 'checked' : ''} style="width:auto;" />
              Rate Limiter
            </label>
            <label style="display:flex;align-items:center;gap:4px;">
              <input type="checkbox" id="wk-cache" ${config.enableCache ? 'checked' : ''} style="width:auto;" />
              Кэш GET
            </label>
            <label style="display:flex;align-items:center;gap:4px;">
              <input type="checkbox" id="wk-retry" ${config.enableRetry ? 'checked' : ''} style="width:auto;" />
              Серверный Retry
            </label>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-secondary" id="wk-regenerate">Сгенерировать скрипт</button>
            <button type="button" class="btn-primary" id="wk-copy">Копировать JS в 1 клик</button>
          </div>
          <div style="font-size:11px;color:${syntax.valid ? 'var(--status-done)' : 'var(--status-error)'};">
            Синтаксис: ${syntax.valid ? 'OK (готов к вставке в Cloudflare Dashboard)' : escapeHtml(syntax.error)}
          </div>
          <textarea id="wk-code-editor" rows="12" style="font-family:var(--font-mono);font-size:11px;">${escapeHtml(code)}</textarea>
          ${statusMsg ? `<div style="font-size:12px;color:var(--accent-primary);">${escapeHtml(statusMsg)}</div>` : ''}
        </div>

        <div class="panel-section" style="display:flex;flex-direction:column;gap:6px;">
          <strong>Прямой деплой через Cloudflare API (опционально)</strong>
          <input type="text" id="wk-proxy-url" placeholder="URL активного базового прокси (*.workers.dev)" />
          <input type="text" id="wk-account-id" placeholder="Cloudflare Account ID" />
          <input type="text" id="wk-script-name" value="prism-ai-proxy" placeholder="Имя воркера" />
          <input type="password" id="wk-api-token" placeholder="Cloudflare API Token (Workers Scripts:Edit)" />
          <button type="button" class="btn-secondary" id="wk-deploy-btn">Опубликовать Worker через API</button>
        </div>
      `;

      container.querySelector('#wk-regenerate')?.addEventListener('click', () => {
        config = {
          allowedOrigin: container.querySelector('#wk-origin')?.value.trim() || '*',
          enableRateLimit: Boolean(container.querySelector('#wk-ratelimit')?.checked),
          maxRequestsPerMinute: 60,
          enableCache: Boolean(container.querySelector('#wk-cache')?.checked),
          enableRetry: Boolean(container.querySelector('#wk-retry')?.checked)
        };
        code = generateCloudflareWorkerScript(config);
        statusMsg = 'Код воркера пересобран.';
        render();
      });

      container.querySelector('#wk-code-editor')?.addEventListener('input', (e) => {
        code = e.target.value;
      });

      container.querySelector('#wk-copy')?.addEventListener('click', async () => {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(code).catch(() => {});
          statusMsg = 'Скрипт скопирован в буфер обмена. Вставьте его в Cloudflare Workers Dashboard.';
          render();
        }
      });

      container.querySelector('#wk-deploy-btn')?.addEventListener('click', async () => {
        const proxyUrl = container.querySelector('#wk-proxy-url')?.value.trim();
        const accountId = container.querySelector('#wk-account-id')?.value.trim();
        const scriptName = container.querySelector('#wk-script-name')?.value.trim() || 'prism-ai-proxy';
        const apiToken = container.querySelector('#wk-api-token')?.value.trim();

        statusMsg = 'Выполняется публикация воркера...';
        render();

        try {
          const res = await deployCloudflareWorkerViaProxy({
            proxyUrl,
            accountId,
            scriptName,
            apiToken,
            scriptCode: code
          });
          statusMsg = `Успешно развёрнуто: ${res.scriptName}`;
        } catch (err) {
          statusMsg = `Ошибка деплоя: ${err.message}`;
        }
        render();
      });
    };

    render();
  }
};
