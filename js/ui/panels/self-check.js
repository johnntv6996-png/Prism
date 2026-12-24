/**
 * @fileoverview Встроенная панель самодиагностики среды (In-App Self-Check — ТЗ 15)
 * и журнал Execution Trace / Raw HTTP Inspector.
 * @module ui/panels/self-check
 */

import { escapeHtml } from '../../security/sanitizer.js';

export const SelfCheckPanel = {
  id: 'panel.selfCheck',
  name: 'Диагностика и Trace',
  kind: 'panel',
  mode: 'pro',
  icon: 'DG',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store, registry } = ctx;

    const runDiagnostics = () => {
      const checks = [
        {
          name: 'HTTPS / Secure Context (Web Crypto)',
          ok: typeof globalThis.crypto?.subtle !== 'undefined'
        },
        {
          name: 'IndexedDB хранилище доступно',
          ok: typeof indexedDB !== 'undefined'
        },
        {
          name: 'Web Workers поддерживаются',
          ok: typeof Worker !== 'undefined'
        },
        {
          name: 'BroadcastChannel (межвкладочная синхронизация)',
          ok: typeof BroadcastChannel !== 'undefined'
        },
        {
          name: 'Зарегистрированные модули без ошибок',
          ok: registry ? registry.getModules().every((m) => m.status !== 'error') : true
        }
      ];
      return checks;
    };

    const render = () => {
      const checks = runDiagnostics();
      const trace = store.get('runtime.executionTrace') || [];

      container.innerHTML = `
        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Самодиагностика среды PRISM</strong>
            <button type="button" class="btn-secondary" id="sc-rerun-btn">Проверить</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            ${checks
              .map(
                (c) => `
              <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 8px;background:var(--bg-surface-2);border-radius:var(--radius-sm);">
                <span>${escapeHtml(c.name)}</span>
                <strong style="color:${c.ok ? 'var(--status-done)' : 'var(--status-error)'};">${c.ok ? 'PASS' : 'WARN'}</strong>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="panel-section">
          <strong>Журнал шагов очереди (Execution Trace)</strong>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${
              trace.length > 0
                ? trace
                    .slice(-15)
                    .reverse()
                    .map(
                      (s) => `
                  <div class="rack-layer" style="font-size:11px;">
                    <div style="display:flex;justify-content:space-between;">
                      <strong>${escapeHtml(s.agentName)}</strong>
                      <span style="font-family:var(--font-mono);">${s.durationMs} мс · ${s.inputTokens + s.outputTokens} tok</span>
                    </div>
                    <div style="color:var(--text-secondary);">Причина: ${escapeHtml(s.reason)}</div>
                  </div>
                `
                    )
                    .join('')
                : '<div style="font-size:12px;color:var(--text-muted);">Выполните запрос, чтобы увидеть трассировку шагов.</div>'
            }
          </div>
        </div>
      `;

      container.querySelector('#sc-rerun-btn')?.addEventListener('click', render);
    };

    store.watch('runtime.executionTrace', render, { signal });
    render();
  }
};
