/**
 * @fileoverview Транспортная панель управления очередью и режимами Simple/Pro (ТЗ 4, 12, 14).
 * @module ui/transport-bar
 */

import { CORE_STATUS } from '../core/types.js';

export function mountTransportBar({ container, store, orchestrator, commands, signal }) {
  if (!container) return () => {};

  container.innerHTML = `
    <div class="transport-group">
      <span class="brand-title">PRISM</span>
      <span class="status-badge" id="tb-kernel-status" data-status="Idle">
        <span class="status-dot"></span>
        <span class="status-label">Idle</span>
      </span>
      <span class="status-badge pro-only" id="tb-transport-status" data-status="Direct" title="Состояние сетевого транспорта">
        <span class="status-dot"></span>
        <span class="status-label">Direct</span>
      </span>
    </div>

    <div class="transport-group">
      <button type="button" class="btn-transport" id="tb-play" title="Продолжить (Play)">▶</button>
      <button type="button" class="btn-transport" id="tb-pause" title="Пауза (Pause)">⏸</button>
      <button type="button" class="btn-transport" id="tb-step" title="Один шаг (Step)">⏭</button>
      <button type="button" class="btn-transport btn-danger" id="tb-stop" title="Мгновенная остановка (Stop < 100ms)">⏹</button>
      <label class="pro-only" style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
        <input type="checkbox" id="tb-breakpoints" />
        Breakpoints
      </label>
    </div>

    <div class="transport-group">
      <span id="tb-steps" style="font-family:var(--font-mono);font-size:12px;">Шаг: 0</span>
      <span id="tb-usage" style="font-family:var(--font-mono);font-size:12px;" title="Токены и стоимость">0 tok · $0.0000</span>
      <button type="button" class="btn-secondary" id="tb-mode-toggle" title="Переключить Simple / Pro (F10)">Simple</button>
      <button type="button" class="btn-icon" id="tb-palette" title="Command Palette (Ctrl+K)">⌘K</button>
    </div>
  `;

  const statusBadge = container.querySelector('#tb-kernel-status');
  const statusLabel = statusBadge.querySelector('.status-label');
  const transportBadge = container.querySelector('#tb-transport-status');
  const transportLabel = transportBadge.querySelector('.status-label');
  const btnPlay = container.querySelector('#tb-play');
  const btnPause = container.querySelector('#tb-pause');
  const btnStep = container.querySelector('#tb-step');
  const btnStop = container.querySelector('#tb-stop');
  const chkBreakpoints = container.querySelector('#tb-breakpoints');
  const stepsEl = container.querySelector('#tb-steps');
  const usageEl = container.querySelector('#tb-usage');
  const btnMode = container.querySelector('#tb-mode-toggle');
  const btnPalette = container.querySelector('#tb-palette');

  btnPlay.addEventListener('click', () => orchestrator.play(), { signal });
  btnPause.addEventListener('click', () => orchestrator.pause(), { signal });
  btnStep.addEventListener('click', () => orchestrator.step(), { signal });
  btnStop.addEventListener('click', () => orchestrator.stop(), { signal });
  chkBreakpoints.addEventListener('change', (e) => orchestrator.setBreakpoints(e.target.checked), { signal });
  btnMode.addEventListener('click', () => commands.execute('studio.toggleMode'), { signal });
  btnPalette.addEventListener('click', () => commands.execute('ui.openCommandPalette'), { signal });

  const renderState = () => {
    const rt = store.get('runtime') || {};
    const studio = store.get('studio') || {};
    const kStatus = rt.kernelStatus || rt.coreStatus || CORE_STATUS.IDLE;
    const tStatus = rt.transportStatus || 'Direct';

    statusBadge.dataset.status = kStatus;
    statusLabel.textContent = kStatus;

    transportBadge.dataset.status = tStatus;
    transportLabel.textContent = tStatus;

    const isRunning = kStatus === CORE_STATUS.RUNNING || kStatus === CORE_STATUS.STEPPING;
    const isPaused = kStatus === CORE_STATUS.PAUSED;

    btnPlay.disabled = !isPaused;
    btnPause.disabled = !isRunning;
    btnStep.disabled = !isPaused;
    btnStop.disabled = !isRunning && !isPaused;

    chkBreakpoints.checked = Boolean(rt.breakpointsEnabled);
    stepsEl.textContent = `Шаг: ${rt.stepCount || 0}`;

    const usage = rt.sessionUsage || {};
    const totalTok = Number(usage.totalTokens || 0);
    const estMark = usage.estimatedTokens > 0 && usage.actualTokens === 0 ? '~' : '';
    const cost = Number(usage.costUsd || 0);
    usageEl.textContent = `${estMark}${totalTok} tok · $${cost.toFixed(4)}`;

    btnMode.textContent = studio.mode === 'pro' ? 'Pro Mode' : 'Simple';
  };

  renderState();
  const unsubRuntime = store.watch('runtime', renderState);
  const unsubStudio = store.watch('studio', renderState);

  const cleanup = () => {
    unsubRuntime();
    unsubStudio();
  };
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class TransportBarComponent {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountTransportBar({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
