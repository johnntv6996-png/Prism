/**
 * @fileoverview Встроенная самодиагностика среды (In-App Self-Check) и таймлайн Waterfall (ТЗ 5, 15).
 * @module ui/panels/self-check
 */

import { MODULE_STATUS } from '../../core/types.js';

export function mountSelfCheckPanel({ container, modules, orchestrator, signal }) {
  if (!container) return () => {};

  const render = () => {
    const allModules = modules.listModules();
    const brokenModules = allModules.filter((m) => m.status === MODULE_STATUS.ERROR);
    const spans = orchestrator.trace.listSpans();

    const checks = [
      { name: 'Web Crypto API (AES-GCM 256)', ok: Boolean(globalThis.crypto?.subtle) },
      { name: 'IndexedDB хранилище', ok: typeof indexedDB !== 'undefined' },
      { name: 'Web Workers (фоновые потоки)', ok: typeof Worker !== 'undefined' },
      {
        name: `Реестр плагинов (${allModules.length} модулей, сбоев: ${brokenModules.length})`,
        ok: brokenModules.length === 0
      }
    ];

    const maxDuration = Math.max(1, ...spans.map((s) => Number(s.durationMs || 1)));

    container.innerHTML = `
      <div class="panel-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="margin:0;">In-App Self-Check</h4>
          <button type="button" class="btn-secondary" id="sc-refresh" style="height:24px;padding:0 8px;">Обновить</button>
        </div>
        ${checks
          .map(
            (c) => `
          <div class="rack-layer" style="display:flex;justify-content:space-between;font-size:12px;">
            <span>${c.name}</span>
            <strong style="color:${c.ok ? 'var(--status-done)' : 'var(--status-error)'};">${c.ok ? 'PASS' : 'FAIL'}</strong>
          </div>
        `
          )
          .join('')}
      </div>

      <div class="panel-section">
        <h4 style="margin:0 0 8px;">Execution Trace (Waterfall — ${spans.length} шагов)</h4>
        ${
          spans.length === 0
            ? '<div style="font-size:12px;color:var(--text-muted);">Очередь ещё не запускалась.</div>'
            : spans
                .slice(-20)
                .map((s) => {
                  const pct = Math.min(100, Math.max(8, Math.round(((s.durationMs || 1) / maxDuration) * 100)));
                  return `
                    <div class="rack-layer" style="font-size:12px;">
                      <div style="display:flex;justify-content:space-between;">
                        <strong>${s.agentName}</strong>
                        <span>${s.durationMs ?? 0} мс · ${s.inputTokens + s.outputTokens} tok</span>
                      </div>
                      <div style="color:var(--text-secondary);font-size:11px;margin:2px 0;">${s.reason || s.ruleId}</div>
                      <div style="height:6px;background:var(--bg-canvas);border-radius:3px;overflow:hidden;">
                        <div style="width:${pct}%;height:100%;background:var(--accent-primary);"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;

    container.querySelector('#sc-refresh')?.addEventListener('click', render);
  };

  render();
  const cleanup = () => {};
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}
