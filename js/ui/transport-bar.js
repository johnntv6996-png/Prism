/**
 * @fileoverview Транспортная панель DAW/IDE (Transport Bar — ТЗ 3, 4, 5, 12).
 * Управляет запуском/паузой/остановкой очереди (< 100 мс), пошаговым режимом Breakpoints,
 * счётчиком шагов, индикатором токенов/стоимости и переключением Simple / Pro Mode (F10).
 * @module ui/transport-bar
 */

import { CORE_STATUS, TRANSPORT_STATUS } from '../core/types.js';
import { escapeHtml } from '../security/sanitizer.js';

export class TransportBarComponent {
  /**
   * @param {{
   *   store: import('../core/state-store.js').StateStore,
   *   orchestrator: import('../engine/orchestrator.js').PrismOrchestrator,
   *   commands: import('../core/command-registry.js').CommandRegistry
   * }} deps
   */
  constructor(deps) {
    this._store = deps.store;
    this._orchestrator = deps.orchestrator;
    this._commands = deps.commands;
  }

  /**
   * @param {HTMLElement} container
   * @param {AbortSignal} signal
   */
  mount(container, signal) {
    const render = () => {
      const studio = this._store.get('studio');
      const runtime = this._store.get('runtime');
      const workspace = this._store.get('workspace');

      const coreStatus = runtime.coreStatus || CORE_STATUS.IDLE;
      const transportStatus = runtime.transportStatus || TRANSPORT_STATUS.DIRECT;
      const usage = runtime.sessionUsage || { totalTokens: 0, estimatedCostUsd: 0 };
      const isSimple = studio.mode === 'simple';

      const agents = workspace.agents || [];
      const agentStatuses = runtime.agentStatuses || {};

      container.innerHTML = `
        <div class="transport-group">
          <span class="brand-title">PRISM</span>
          <span class="status-badge" data-status="${escapeHtml(coreStatus)}">
            <span class="status-dot"></span>
            <span>${escapeHtml(coreStatus)}</span>
          </span>
        </div>

        <div class="transport-group pro-only" role="toolbar" aria-label="Управление очередью">
          <button type="button" class="btn-icon" id="tb-play" title="Продолжить очередь (Play)">▶ Play</button>
          <button type="button" class="btn-icon" id="tb-pause" title="Пауза (Pause)">⏸ Pause</button>
          <button type="button" class="btn-icon" id="tb-step" title="Один шаг (Step)">⏭ Step</button>
          <button type="button" class="btn-danger" id="tb-stop" title="Мгновенная остановка (Stop < 100мс)">⏹ Stop</button>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-secondary);margin-left:4px;">
            <input type="checkbox" id="tb-breakpoints" ${runtime.breakpointsEnabled ? 'checked' : ''} style="width:auto;" />
            Breakpoints
          </label>
        </div>

        <div class="transport-group">
          <span style="font-size:12px;color:var(--text-secondary);" title="Счётчик шагов и расхода сессии">
            Шаги: <strong>${runtime.stepCount || 0}</strong> ·
            Токены: <strong>${usage.totalTokens || 0}</strong>
            ($${Number(usage.estimatedCostUsd || 0).toFixed(4)})
          </span>

          <span class="status-badge pro-only" data-status="${
            transportStatus === TRANSPORT_STATUS.WORKER_ACTIVE ? 'Done' : 'Idle'
          }" title="Статус сетевого транспорта">
            <span class="status-dot"></span>
            <span>${escapeHtml(transportStatus)}</span>
          </span>

          <div class="pro-only" style="display:flex;gap:4px;" title="Поканальные индикаторы агентов">
            ${agents
              .map((a) => {
                const st = agentStatuses[a.id] || 'Standby';
                return `<span class="status-badge" data-status="${escapeHtml(st)}">${escapeHtml(a.name)}: ${escapeHtml(st)}</span>`;
              })
              .join('')}
          </div>
        </div>

        <div class="transport-group">
          <button type="button" class="btn-secondary" id="tb-templates" title="Шаблоны старта">Шаблоны</button>
          <button type="button" class="btn-secondary" id="tb-cmd-palette" title="Command Palette (Ctrl+K)">Ctrl+K</button>
          <button type="button" class="btn-primary" id="tb-toggle-mode" title="Переключить Simple / Pro Mode (F10)">
            ${isSimple ? 'Переключить в Pro' : 'Simple Mode'}
          </button>
          <button type="button" class="btn-icon" id="tb-settings" title="Настройки Студии и Темы">⚙</button>
        </div>
      `;

      container.querySelector('#tb-play')?.addEventListener('click', () => this._orchestrator.play());
      container.querySelector('#tb-pause')?.addEventListener('click', () => this._orchestrator.pause());
      container.querySelector('#tb-step')?.addEventListener('click', () => this._orchestrator.step());
      container.querySelector('#tb-stop')?.addEventListener('click', () => this._orchestrator.stop('Остановлено пользователем'));

      const bpCheckbox = container.querySelector('#tb-breakpoints');
      if (bpCheckbox) {
        bpCheckbox.addEventListener('change', () => {
          this._orchestrator.setBreakpoints(bpCheckbox.checked);
        });
      }

      container.querySelector('#tb-toggle-mode')?.addEventListener('click', () => {
        this._commands.execute('app.toggleMode');
      });

      container.querySelector('#tb-cmd-palette')?.addEventListener('click', () => {
        this._commands.execute('ui.openCommandPalette');
      });

      container.querySelector('#tb-templates')?.addEventListener('click', () => {
        this._commands.execute('ui.openTemplatesModal');
      });

      container.querySelector('#tb-settings')?.addEventListener('click', () => {
        this._commands.execute('ui.openStudioSettings');
      });
    };

    this._store.watch('runtime', render, { signal });
    this._store.watch('studio.mode', render, { signal });
    this._store.watch('workspace.agents', render, { signal });
    render();
  }
}
