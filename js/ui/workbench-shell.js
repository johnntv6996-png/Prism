/**
 * @fileoverview Главная оболочка Workbench DAW/IDE (ТЗ 3, 12, 14).
 * @module ui/workbench-shell
 */

import { escapeHtml } from '../security/sanitizer.js';

export function mountWorkbenchShell({ root, store, commands, modules, studioRepo, workspaceRepo, templates = [], applyTemplate }) {
  const appEl = root || document.getElementById('prism-app');
  const activityBar = document.getElementById('prism-activity-bar');
  const inspectorEl = document.getElementById('prism-inspector');
  const resizerEl = document.getElementById('prism-resizer');
  const modalBackdrop = document.getElementById('prism-modal-backdrop');

  let activePanelId = 'panel-patchbay';
  let mountedCleanup = null;

  const syncThemeAndMode = () => {
    const studio = store.get('studio') || {};
    const html = document.documentElement;
    html.dataset.theme = studio.theme || 'dark-studio';
    html.dataset.density = studio.density || 'comfortable';
    html.dataset.mode = studio.mode || 'simple';
  };

  const renderInspector = () => {
    if (!inspectorEl) return;
    const panelModules = modules.getModulesByKind('panel');
    if (!panelModules.some((m) => m.id === activePanelId) && panelModules.length > 0) {
      activePanelId = panelModules[0].id;
    }

    if (activityBar) {
      activityBar.innerHTML = panelModules
        .map(
          (m) => `
          <button type="button" class="btn-icon ${m.id === activePanelId ? 'active' : ''}"
            data-panel-id="${escapeHtml(m.id)}" title="${escapeHtml(m.name)}">
            ${escapeHtml(m.icon || '⚙')}
          </button>
        `
        )
        .join('');
      activityBar.querySelectorAll('[data-panel-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activePanelId = btn.dataset.panelId;
          renderInspector();
        });
      });
    }

    inspectorEl.innerHTML = `
      <div class="prism-inspector-tabs">
        ${panelModules
          .map(
            (m) => `
            <button type="button" class="tab-btn ${m.id === activePanelId ? 'active' : ''}" data-tab-id="${escapeHtml(m.id)}">
              ${escapeHtml(m.name)}
            </button>
          `
          )
          .join('')}
      </div>
      <div class="prism-inspector-body" id="prism-inspector-slot"></div>
    `;

    inspectorEl.querySelectorAll('[data-tab-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePanelId = btn.dataset.tabId;
        renderInspector();
      });
    });

    if (typeof mountedCleanup === 'function') {
      mountedCleanup();
      mountedCleanup = null;
    }
    const slot = inspectorEl.querySelector('#prism-inspector-slot');
    if (slot && activePanelId) {
      mountedCleanup = modules.mountModule(activePanelId, slot);
    }
  };

  // Мобильная навигация (< 768px — ТЗ 12, D-30)
  document.querySelectorAll('[data-mobile-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.mobileNav;
      if (appEl) appEl.dataset.mobileTab = view;
      document.querySelectorAll('[data-mobile-nav]').forEach((b) => b.classList.toggle('active', b === btn));
      if (view === 'studio') {
        activePanelId = 'panel-vault';
        renderInspector();
      }
    });
  });

  // Перетаскиваемый разделитель инспектора
  if (resizerEl && inspectorEl) {
    resizerEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const onMove = (ev) => {
        const nextWidth = Math.min(640, Math.max(260, window.innerWidth - ev.clientX));
        inspectorEl.style.width = `${nextWidth}px`;
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  const openTemplatesModal = () => {
    if (!modalBackdrop) return;
    modalBackdrop.hidden = false;
    modalBackdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-label="Выбор шаблона старта">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">Шаблоны старта PRISM</h3>
          <button type="button" class="btn-icon" id="tpl-close">✕</button>
        </div>
        <div class="template-grid">
          ${templates
            .map(
              (t) => `
              <button type="button" class="template-card" data-tpl-id="${escapeHtml(t.id)}">
                <div style="font-weight:700;margin-bottom:4px;">${escapeHtml(t.title || t.name || t.id)}</div>
                <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(t.description || '')}</div>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;
    modalBackdrop.querySelector('#tpl-close')?.addEventListener('click', () => {
      modalBackdrop.hidden = true;
    });
    modalBackdrop.querySelectorAll('[data-tpl-id]').forEach((card) => {
      card.addEventListener('click', async () => {
        const tplId = card.dataset.tplId;
        if (applyTemplate) {
          const room = applyTemplate(store, tplId);
          if (room && workspaceRepo) await workspaceRepo.save(room);
        }
        modalBackdrop.hidden = true;
      });
    });
  };

  syncThemeAndMode();
  renderInspector();
  const unsubStudio = store.watch('studio', syncThemeAndMode);

  return {
    openTemplatesModal,
    refreshInspector: renderInspector,
    destroy: () => {
      unsubStudio();
      mountedCleanup?.();
    }
  };
}

export class WorkbenchShell {
  constructor(ctx) { this._api = mountWorkbenchShell(ctx); }
  openTemplatesModal() { this._api.openTemplatesModal(); }
  refreshInspector() { this._api.refreshInspector(); }
}
