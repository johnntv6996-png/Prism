/**
 * @fileoverview Единый пул ассетов комнаты (Asset Browser / Media Pool — ТЗ 9)
 * и безопасный предпросмотр сгенерированных артефактов строго в <iframe sandbox="allow-scripts"> (ТЗ 11).
 * @module ui/panels/asset-browser
 */

import { createSandboxedPreviewIframe, escapeHtml } from '../../security/sanitizer.js';

export const AssetBrowserPanel = {
  id: 'panel.assets',
  name: 'Пул ассетов и Артефакты',
  kind: 'panel',
  mode: 'pro',
  icon: 'AS',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store, assetPool } = ctx;

    const render = () => {
      const assets = store.get('workspace.assets') || [];

      container.innerHTML = `
        <div class="panel-section" style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>Пул ассетов комнаты (${assets.length})</strong>
            <label class="btn-primary" style="cursor:pointer;">
              + Загрузить
              <input type="file" id="ab-upload-input" multiple hidden />
            </label>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${
              assets.length > 0
                ? assets
                    .map(
                      (a) => `
                  <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;">
                    <div style="font-size:12px;">
                      <strong>${escapeHtml(a.name)}</strong>
                      <div style="font-size:11px;color:var(--text-secondary);">SHA-256: <code>${escapeHtml(
                        String(a.sha256 || '').slice(0, 12)
                      )}...</code> · ${Math.ceil((a.size || 0) / 1024)} КБ</div>
                    </div>
                    <button type="button" class="btn-secondary" data-ab-preview="${escapeHtml(a.sha256)}">Превью</button>
                  </div>
                `
                    )
                    .join('')
                : '<div style="font-size:12px;color:var(--text-muted);">Файлы комнаты хранятся здесь с дедупликацией по SHA-256.</div>'
            }
          </div>
        </div>
        <div class="panel-section" id="ab-preview-box" hidden>
          <strong>Песочница предпросмотра (sandbox="allow-scripts")</strong>
          <div id="ab-preview-frame-host" style="height:240px;margin-top:8px;border:1px solid var(--border-subtle);border-radius:var(--radius-sm);overflow:hidden;"></div>
        </div>
      `;

      container.querySelector('#ab-upload-input')?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!assetPool || files.length === 0) return;

        const current = [...(store.get('workspace.assets') || [])];
        for (const file of files) {
          const buf = await file.arrayBuffer();
          const meta = await assetPool.storeAsset({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            data: buf,
            kind: file.type.startsWith('image/') ? 'image' : 'document'
          });
          if (!current.some((x) => x.sha256 === meta.sha256)) {
            current.push(meta);
          }
        }
        store.set('workspace.assets', current);
      });

      container.querySelectorAll('[data-ab-preview]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sha = btn.getAttribute('data-ab-preview');
          if (!assetPool || !sha) return;
          const record = await assetPool.getAssetBlob(sha);
          const box = container.querySelector('#ab-preview-box');
          const host = container.querySelector('#ab-preview-frame-host');
          if (!record || !box || !host) return;

          box.hidden = false;
          host.innerHTML = '';
          const textContent =
            typeof record.data === 'string'
              ? record.data
              : new TextDecoder().decode(record.data);

          const iframe = createSandboxedPreviewIframe(document, textContent);
          host.appendChild(iframe);
        });
      });
    };

    store.watch('workspace.assets', render, { signal });
    render();
  }
};
