/**
 * @fileoverview Инспектор «Рентген пакета» (Context X-Ray — ТЗ 8) и панель Memory Bank.
 * Визуальная тепловая шкала распределения токенов по слоям и управление структурированной памятью.
 * @module ui/panels/context-xray
 */

import { buildAgentContextPacket } from '../../domain/context-builder.js';
import { escapeHtml } from '../../security/sanitizer.js';

export const ContextXrayPanel = {
  id: 'panel.contextXray',
  name: 'Context X-Ray и Память',
  kind: 'panel',
  mode: 'pro',
  icon: 'XR',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store } = ctx;

    const render = () => {
      const workspace = store.get('workspace');
      const studio = store.get('studio');
      const targetAgent = workspace.agents?.[0] || {
        id: 'preview',
        name: 'Агент',
        simplePrompt: '',
        promptRack: []
      };

      const packet = buildAgentContextPacket({
        agent: targetAgent,
        workspace,
        mode: studio.mode || 'pro'
      });

      const { xray } = packet;
      const pctUsed = Math.min(100, Math.round((xray.usedTokens / Math.max(1, xray.totalBudget)) * 100));
      const memEntries = Object.entries(workspace.memoryBank || {});

      container.innerHTML = `
        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong>Рентген пакета (${escapeHtml(targetAgent.name)})</strong>
            <span style="font-family:var(--font-mono);font-size:11px;">${xray.usedTokens} / ${xray.totalBudget} tok (${pctUsed}%)</span>
          </div>
          <div style="height:10px;background:var(--bg-surface-0);border-radius:999px;overflow:hidden;border:1px solid var(--border-subtle);margin-bottom:10px;">
            <div style="height:100%;width:${pctUsed}%;background:${pctUsed > 85 ? 'var(--status-error)' : 'var(--accent-primary)'};"></div>
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;">
            ${xray.layers
              .map(
                (l) => `
              <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 8px;background:var(--bg-surface-2);border-radius:var(--radius-sm);">
                <span>${escapeHtml(l.label)}</span>
                <strong style="font-family:var(--font-mono);">${l.tokens} tok</strong>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Memory Bank (${memEntries.length})</strong>
          </div>
          <div style="display:flex;gap:4px;margin-bottom:8px;">
            <input type="text" id="mem-new-key" placeholder="Ключ (напр. goal)" />
            <input type="text" id="mem-new-val" placeholder="Значение" />
            <button type="button" class="btn-primary" id="mem-add-btn">+</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${
              memEntries.length > 0
                ? memEntries
                    .map(
                      ([k, v]) => `
                  <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <div style="font-size:12px;">
                      <code>${escapeHtml(k)}</code>: <span>${escapeHtml(String(v))}</span>
                    </div>
                    <button type="button" class="btn-icon" data-mem-del="${escapeHtml(k)}">✕</button>
                  </div>
                `
                    )
                    .join('')
                : '<div style="font-size:12px;color:var(--text-muted);">Записей памяти пока нет. Агенты могут писать сюда через тег &lt;memory_write&gt;.</div>'
            }
          </div>
        </div>
      `;

      container.querySelector('#mem-add-btn')?.addEventListener('click', () => {
        const k = container.querySelector('#mem-new-key')?.value.trim();
        const v = container.querySelector('#mem-new-val')?.value.trim();
        if (!k) return;
        const nextMem = { ...(store.get('workspace.memoryBank') || {}), [k]: v };
        store.set('workspace.memoryBank', nextMem);
      });

      container.querySelectorAll('[data-mem-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-mem-del');
          const nextMem = { ...(store.get('workspace.memoryBank') || {}) };
          delete nextMem[k];
          store.set('workspace.memoryBank', nextMem);
        });
      });
    };

    store.watch('workspace.messages', render, { signal });
    store.watch('workspace.memoryBank', render, { signal });
    store.watch('workspace.agents', render, { signal });
    render();
  }
};
