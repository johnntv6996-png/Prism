/**
 * @fileoverview Главная модульная оболочка Workbench DAW/IDE (ТЗ 3, 12, 13, 14).
 * Управляет темами (Dark Studio, Light Paper, High Contrast), плотностью интерфейса,
 * переключением Simple / Pro Mode (F10), вкладками инспекторов, ресайзером сплит-панелей,
 * мобильным адаптивом (< 768px) и стартовым окном шаблонов.
 * @module ui/workbench-shell
 */

import { PROJECT_TEMPLATES, applyProjectTemplate } from '../presets/project-templates.js';
import { escapeHtml } from '../security/sanitizer.js';
import { CommandPaletteComponent } from './command-palette.js';
import { mountWithErrorBoundary } from './error-boundary.js';
import { SmartInputComponent } from './smart-input.js';
import { TransportBarComponent } from './transport-bar.js';
import { VirtualFeedComponent } from './virtual-feed.js';

export class WorkbenchShell {
  /**
   * @param {{
   *   store: import('../core/state-store.js').StateStore,
   *   bus: import('../core/event-bus.js').TypedEventBus,
   *   commands: import('../core/command-registry.js').CommandRegistry,
   *   registry: import('../core/module-registry.js').ModuleRegistry,
   *   orchestrator: import('../engine/orchestrator.js').PrismOrchestrator,
   *   checkpointManager: import('../engine/checkpoint-manager.js').CheckpointManager,
   *   assetPool?: import('../storage/asset-pool.js').AssetPoolManager,
   *   vault?: import('../security/crypto-vault.js').WebCryptoVault,
   *   networkClient?: import('../adapters/network-client.js').PrismNetworkClient
   * }} deps
   */
  constructor(deps) {
    this._deps = deps;
    this._store = deps.store;
    this._commands = deps.commands;
    this._registry = deps.registry;
    this._activeInspectorTab = 'panel.patchbay';
    this._abortController = new AbortController();
    this._palette = new CommandPaletteComponent({ commands: deps.commands });
  }

  mount() {
    const signal = this._abortController.signal;
    const appRoot = document.getElementById('prism-app');
    const transportHost = document.getElementById('prism-transport');
    const feedHost = document.getElementById('prism-feed');
    const inputHost = document.getElementById('prism-input');
    const activityBar = document.getElementById('prism-activity-bar');
    const inspectorTabs = document.getElementById('prism-inspector-tabs');
    const inspectorBody = document.getElementById('prism-inspector-body');
    const resizer = document.getElementById('prism-resizer');
    const mobileNav = document.getElementById('prism-mobile-nav');

    const syncRootAttributes = () => {
      const studio = this._store.get('studio');
      if (!appRoot) return;
      appRoot.setAttribute('data-mode', studio.mode || 'simple');
      appRoot.setAttribute('data-theme', studio.theme || 'dark-studio');
      appRoot.setAttribute('data-density', studio.density || 'comfortable');
      if (studio.inspectorWidthPx) {
        appRoot.style.setProperty('--inspector-width', `${studio.inspectorWidthPx}px`);
      }
    };

    this._store.watch('studio', syncRootAttributes, { signal });
    syncRootAttributes();

    // Монтируем ядро UI: Transport, Feed, Input
    if (transportHost) {
      new TransportBarComponent(this._deps).mount(transportHost, signal);
    }
    if (feedHost) {
      new VirtualFeedComponent(this._deps).mount(feedHost, signal);
    }
    if (inputHost) {
      new SmartInputComponent(this._deps).mount(inputHost, signal);
    }

    // Рендер вкладок инспектора и Activity Bar из зарегистрированных плагинов
    const renderPanels = async () => {
      const panels = this._registry.getModulesByKind('panel');
      if (panels.length === 0) return;

      if (!panels.some((p) => p.id === this._activeInspectorTab)) {
        this._activeInspectorTab = panels[0].id;
      }

      if (activityBar) {
        activityBar.innerHTML = panels
          .map(
            (p) => `
            <button
              type="button"
              class="btn-icon ${p.id === this._activeInspectorTab ? 'active' : ''}"
              data-panel-id="${escapeHtml(p.id)}"
              title="${escapeHtml(p.name)}"
              style="width:36px;height:36px;font-weight:700;"
            >${escapeHtml(p.icon || p.name.slice(0, 2))}</button>
          `
          )
          .join('');
      }

      if (inspectorTabs) {
        inspectorTabs.innerHTML = panels
          .map(
            (p) => `
            <button
              type="button"
              class="tab-btn ${p.id === this._activeInspectorTab ? 'active' : ''}"
              data-panel-id="${escapeHtml(p.id)}"
            >${escapeHtml(p.name)}</button>
          `
          )
          .join('');
      }

      if (inspectorBody) {
        const activePanel = panels.find((p) => p.id === this._activeInspectorTab);
        if (activePanel) {
          inspectorBody.innerHTML = '';
          await mountWithErrorBoundary({
            container: inspectorBody,
            moduleId: activePanel.id,
            renderFn: (el) => activePanel.mount(el, this._deps, signal),
            onRetry: () => renderPanels()
          });
        }
      }
    };

    const handleTabClick = (e) => {
      const btn = e.target.closest('[data-panel-id]');
      if (!btn) return;
      this._activeInspectorTab = btn.getAttribute('data-panel-id');
      renderPanels();
    };

    activityBar?.addEventListener('click', handleTabClick, { signal });
    inspectorTabs?.addEventListener('click', handleTabClick, { signal });

    // Ресайзер сплит-панели
    if (resizer && appRoot) {
      let dragging = false;
      resizer.addEventListener('mousedown', () => {
        dragging = true;
      }, { signal });
      window.addEventListener(
        'mousemove',
        (e) => {
          if (!dragging) return;
          const nextWidth = Math.max(260, Math.min(640, window.innerWidth - e.clientX));
          this._store.set('studio.inspectorWidthPx', nextWidth);
        },
        { signal }
      );
      window.addEventListener(
        'mouseup',
        () => {
          dragging = false;
        },
        { signal }
      );
    }

    // Мобильная навигация (< 768px)
    mobileNav?.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('[data-mobile-tab]');
        if (!btn || !appRoot) return;
        const tab = btn.getAttribute('data-mobile-tab');
        appRoot.setAttribute('data-mobile-tab', tab);
        mobileNav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        if (tab === 'inspector' || tab === 'studio') {
          if (this._store.get('studio.mode') === 'simple') {
            this._store.set('studio.mode', 'pro');
          }
          if (tab === 'studio') {
            this._activeInspectorTab = 'panel.vault';
            renderPanels();
          }
        }
      },
      { signal }
    );

    // Глобальные горячие клавиши (F10, Ctrl+K, Ctrl+Z, Ctrl+Y, Esc)
    window.addEventListener(
      'keydown',
      async (e) => {
        if (e.key === 'F10') {
          e.preventDefault();
          await this._commands.execute('app.toggleMode');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          this._palette.open();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          if (document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
            e.preventDefault();
            await this._commands.undo();
          }
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
          if (document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
            e.preventDefault();
            await this._commands.redo();
          }
        } else if (e.key === 'Escape') {
          const modal = document.getElementById('prism-modal');
          if (modal && !modal.hidden) {
            modal.hidden = true;
            modal.innerHTML = '';
          }
        }
      },
      { signal }
    );

    renderPanels();
  }

  openTemplatesModal() {
    const modal = document.getElementById('prism-modal');
    if (!modal) return;
    modal.hidden = false;
    modal.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Шаблоны старта PRISM">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h2 style="margin:0;font-size:16px;">Быстрый старт PRISM — Выберите шаблон</h2>
          <button type="button" class="btn-icon" id="tpl-close">✕</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${PROJECT_TEMPLATES.map(
            (tpl) => `
            <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <div>
                <strong>${escapeHtml(tpl.name)}</strong>
                <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(tpl.description)}</div>
              </div>
              <button type="button" class="btn-primary" data-tpl-id="${escapeHtml(tpl.id)}">Запустить</button>
            </div>
          `
          ).join('')}
        </div>
      </div>
    `;

    modal.querySelector('#tpl-close')?.addEventListener('click', () => {
      modal.hidden = true;
      modal.innerHTML = '';
    });

    modal.querySelectorAll('[data-tpl-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-tpl-id');
        applyProjectTemplate(this._store, id);
        modal.hidden = true;
        modal.innerHTML = '';
      });
    });
  }

  openStudioSettingsModal() {
    const modal = document.getElementById('prism-modal');
    if (!modal) return;
    const studio = this._store.get('studio');

    modal.hidden = false;
    modal.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Настройки Студии">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h2 style="margin:0;font-size:16px;">Настройки Студии PRISM</h2>
          <button type="button" class="btn-icon" id="set-close">✕</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px;">
          <label>
            <span style="display:block;font-size:12px;margin-bottom:4px;">Тема оформления</span>
            <select id="set-theme">
              <option value="dark-studio" ${studio.theme === 'dark-studio' ? 'selected' : ''}>Dark Studio (Тёмная)</option>
              <option value="light-paper" ${studio.theme === 'light-paper' ? 'selected' : ''}>Light Paper (Светлая)</option>
              <option value="high-contrast" ${studio.theme === 'high-contrast' ? 'selected' : ''}>High Contrast (WCAG AAA)</option>
            </select>
          </label>
          <label>
            <span style="display:block;font-size:12px;margin-bottom:4px;">Плотность интерфейса</span>
            <select id="set-density">
              <option value="comfortable" ${studio.density === 'comfortable' ? 'selected' : ''}>Comfortable (Стандарт)</option>
              <option value="compact" ${studio.density === 'compact' ? 'selected' : ''}>Compact (Компактная)</option>
            </select>
          </label>
        </div>
      </div>
    `;

    modal.querySelector('#set-close')?.addEventListener('click', () => {
      modal.hidden = true;
      modal.innerHTML = '';
    });

    modal.querySelector('#set-theme')?.addEventListener('change', (e) => {
      this._store.set('studio.theme', e.target.value);
    });

    modal.querySelector('#set-density')?.addEventListener('change', (e) => {
      this._store.set('studio.density', e.target.value);
    });
  }

  openCommandPalette() {
    this._palette.open();
  }

  unmount() {
    this._abortController.abort();
  }
}
