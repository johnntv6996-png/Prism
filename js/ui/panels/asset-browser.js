/**
 * @fileoverview Пул ассетов комнаты (Asset Browser / Media Pool) с SHA-256 и безопасным iframe-превью (ТЗ 9, 11).
 * @module ui/panels/asset-browser
 */

import { escapeHtml, createSandboxedPreviewIframe } from '../../security/sanitizer.js';

export function mountAssetBrowserPanel({ container, store, assetPool, signal }) {
  if (!container) return () => {};

  const render = () => {
    const ws = store.get('workspace');
    const assets = ws?.assets || [];

    container.innerHTML = `
      <div class="panel-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="margin:0;">Пул файлов комнаты (${assets.length})</h4>
          <button type="button" class="btn-secondary" id="ab-vacuum" style="height:24px;padding:0 8px;">Vacuum</button>
        </div>
        ${assets.length === 0 ? '<div style="font-size:12px;color:var(--text-muted);">Файлы ещё не загружены.</div>' : ''}
        <div>
          ${assets
            .map(
              (a, idx) => `
              <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
                <div>
                  <strong>${escapeHtml(a.name)}</strong><br/>
                  <span style="color:var(--text-muted);">${escapeHtml(a.mimeType)} · SHA: ${escapeHtml(String(a.sha256 || '').slice(0, 10))}</span>
                </div>
                <button type="button" class="btn-icon" data-preview-idx="${idx}" style="height:24px;padding:0 8px;">Превью</button>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
      <div class="panel-section" id="ab-preview-slot"></div>
    `;

    container.querySelector('#ab-vacuum')?.addEventListener('click', async () => {
      if (!assetPool) return;
      const activeHashes = new Set(assets.map((a) => a.sha256));
      await assetPool.vacuum(activeHashes);
      render();
    });

    container.querySelectorAll('[data-preview-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const asset = assets[Number(btn.dataset.previewIdx)];
        const slot = container.querySelector('#ab-preview-slot');
        if (!asset || !slot) return;
        slot.innerHTML = '';
        const text = asset.textContent || asset.textExtract || '';
        if (/html|svg/i.test(asset.mimeType || asset.name)) {
          const iframe = createSandboxedPreviewIframe(text);
          slot.appendChild(iframe);
        } else {
          const pre = document.createElement('pre');
          pre.style.cssText = 'font-size:11px;white-space:pre-wrap;background:var(--bg-canvas);padding:8px;border-radius:4px;';
          pre.textContent = text || '[Бинарный файл]';
          slot.appendChild(pre);
        }
      });
    });
  };

  render();
  const unsub = store.watch('workspace', render);
  const cleanup = () => unsub();
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class AssetBrowserPanel {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountAssetBrowserPanel({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
