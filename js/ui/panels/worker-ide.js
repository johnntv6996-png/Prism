/**
 * @fileoverview Встроенная студия Cloudflare Worker (Worker IDE Panel — ТЗ 7).
 * @module ui/panels/worker-ide
 */

import {
  generateCloudflareWorkerScript,
  validateWorkerScriptSyntax,
  deployWorkerViaProxy
} from '../../adapters/worker-generator.js';

export function mountWorkerIdePanel({ container, signal }) {
  if (!container) return () => {};

  container.innerHTML = `
    <div class="panel-section">
      <h4 style="margin:0 0 8px;">Конструктор Cloudflare Worker Proxy</h4>
      <input type="text" id="wi-origin" value="*" placeholder="Allowed Origin (например, https://user.github.io)" style="margin-bottom:6px;" />
      <input type="text" id="wi-target" value="https://api.openai.com/v1" placeholder="Default Target Base URL" style="margin-bottom:6px;" />
      <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-bottom:8px;">
        <label><input type="checkbox" id="wi-ratelimit" checked /> Rate Limiter</label>
        <label><input type="checkbox" id="wi-retry" checked /> Server Retry</label>
        <label><input type="checkbox" id="wi-cache" /> GET Cache</label>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <button type="button" class="btn-primary" id="wi-generate">Сгенерировать</button>
        <button type="button" class="btn-secondary" id="wi-validate">Проверить синтаксис</button>
        <button type="button" class="btn-secondary" id="wi-copy">Копировать код</button>
      </div>
      <textarea class="code-input" id="wi-code" rows="12"></textarea>
      <div id="wi-status" style="font-size:12px;margin-top:6px;color:var(--text-secondary);"></div>
    </div>

    <div class="panel-section">
      <h4 style="margin:0 0 6px;">Прямой деплой через активный прокси-воркер</h4>
      <input type="text" id="wi-acc-id" placeholder="Cloudflare Account ID" style="margin-bottom:6px;" />
      <input type="password" id="wi-api-token" placeholder="Cloudflare API Token" style="margin-bottom:6px;" />
      <input type="text" id="wi-script-name" value="prism-proxy" placeholder="Имя скрипта воркера" style="margin-bottom:6px;" />
      <input type="text" id="wi-proxy-url" placeholder="URL активного базового воркер-прокси" style="margin-bottom:6px;" />
      <button type="button" class="btn-primary" id="wi-deploy">Деплой в Cloudflare</button>
    </div>
  `;

  const codeArea = container.querySelector('#wi-code');
  const statusEl = container.querySelector('#wi-status');

  const regenerate = () => {
    codeArea.value = generateCloudflareWorkerScript({
      allowedOrigin: container.querySelector('#wi-origin').value.trim() || '*',
      defaultTargetBase: container.querySelector('#wi-target').value.trim() || 'https://api.openai.com/v1',
      enableRateLimit: container.querySelector('#wi-ratelimit').checked,
      enableRetry: container.querySelector('#wi-retry').checked,
      enableCache: container.querySelector('#wi-cache').checked
    });
  };

  regenerate();

  container.querySelector('#wi-generate').addEventListener('click', () => {
    regenerate();
    statusEl.textContent = '✓ Код Cloudflare Worker обновлён.';
  });

  container.querySelector('#wi-validate').addEventListener('click', () => {
    const res = validateWorkerScriptSyntax(codeArea.value);
    statusEl.textContent = res.valid ? '✓ Синтаксис корректен.' : `✕ ${res.error}`;
  });

  container.querySelector('#wi-copy').addEventListener('click', async () => {
    await navigator.clipboard?.writeText(codeArea.value);
    statusEl.textContent = '✓ Код скопирован в буфер обмена.';
  });

  container.querySelector('#wi-deploy').addEventListener('click', async () => {
    try {
      statusEl.textContent = 'Выполняется деплой...';
      const res = await deployWorkerViaProxy({
        accountId: container.querySelector('#wi-acc-id').value.trim(),
        apiToken: container.querySelector('#wi-api-token').value.trim(),
        scriptName: container.querySelector('#wi-script-name').value.trim(),
        proxyWorkerUrl: container.querySelector('#wi-proxy-url').value.trim(),
        scriptContent: codeArea.value
      });
      statusEl.textContent = `✓ Воркер «${res.scriptName}» успешно опубликован.`;
    } catch (err) {
      statusEl.textContent = `✕ ${err.message}`;
    }
  });

  const cleanup = () => {};
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class WorkerIdePanel {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountWorkerIdePanel({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
