/**
 * @fileoverview Инспектор «Рентген пакета» (Context X-Ray) и панель Memory Bank (ТЗ 8).
 * @module ui/panels/context-xray
 */

import { buildContextPackage } from '../../domain/context-builder.js';
import { escapeHtml } from '../../security/sanitizer.js';

export function mountContextXrayPanel({ container, store, workspaceRepo, signal }) {
  if (!container) return () => {};

  const render = () => {
    const ws = store.get('workspace');
    const studio = store.get('studio') || {};
    if (!ws) return;
    const agent = ws.agents?.[0];
    const pkg = agent ? buildContextPackage({ agent, workspace: ws, studioMode: studio.mode || 'pro' }) : null;
    const xray = pkg?.xray || { totalBudget: 8192, usedTokens: 0, layers: [] };
    const pct = Math.min(100, Math.round((xray.usedTokens / Math.max(1, xray.totalBudget)) * 100));
    const memEntries = Object.entries(ws.memoryBank || {});

    container.innerHTML = `
      <div class="panel-section">
        <h4 style="margin:0 0 6px;">Context X-Ray (${xray.usedTokens} / ${xray.totalBudget} tok · ${pct}%)</h4>
        <div style="height:8px;background:var(--bg-canvas);border-radius:4px;overflow:hidden;margin-bottom:10px;">
          <div style="width:${pct}%;height:100%;background:var(--accent-primary);"></div>
        </div>
        ${xray.layers
          .map(
            (l) => `
            <div class="rack-layer" style="display:flex;justify-content:space-between;font-size:12px;">
              <span>${escapeHtml(l.label)}</span>
              <strong>${l.tokens} tok</strong>
            </div>
          `
          )
          .join('')}
      </div>

      <div class="panel-section">
        <h4 style="margin:0 0 6px;">Memory Bank (Память комнаты)</h4>
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <input type="text" id="cx-mem-key" placeholder="Ключ" />
          <input type="text" id="cx-mem-val" placeholder="Значение" />
          <button type="button" class="btn-primary" id="cx-mem-add">+</button>
        </div>
        ${memEntries.length === 0 ? '<div style="font-size:12px;color:var(--text-muted);">Память пуста.</div>' : ''}
        ${memEntries
          .map(
            ([k, v]) => `
            <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
              <span><strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v))}</span>
              <button type="button" class="btn-danger" data-del-mem="${escapeHtml(k)}" style="height:20px;padding:0 6px;">✕</button>
            </div>
          `
          )
          .join('')}
      </div>
    `;

    container.querySelector('#cx-mem-add')?.addEventListener('click', async () => {
      const k = container.querySelector('#cx-mem-key').value.trim();
      const v = container.querySelector('#cx-mem-val').value.trim();
      if (!k) return;
      const nextMem = { ...(ws.memoryBank || {}), [k]: v };
      const updated = { ...ws, memoryBank: nextMem };
      store.set('workspace', updated);
      await workspaceRepo?.save(updated);
      render();
    });

    container.querySelectorAll('[data-del-mem]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMem = { ...(ws.memoryBank || {}) };
        delete nextMem[btn.dataset.delMem];
        const updated = { ...ws, memoryBank: nextMem };
        store.set('workspace', updated);
        await workspaceRepo?.save(updated);
        render();
      });
    });
  };

  render();
  const unsub = store.watch('workspace', render);
  const cleanup = () => unsub();
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class ContextXrayPanel {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountContextXrayPanel({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
