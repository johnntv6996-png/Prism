/**
 * @fileoverview Визуальный граф-конструктор связей и матрица маршрутизации (Patchbay Canvas — ТЗ 6, 12).
 * Позволяет добавлять агентов, настраивать приоритеты правил маршрутизации и визуально коммутировать узлы.
 * @module ui/panels/patchbay-canvas
 */

import { BUS_TYPE } from '../../core/types.js';
import { createAgentSchema, createRoutingRuleSchema } from '../../domain/schemas.js';
import { escapeHtml } from '../../security/sanitizer.js';
import { renderStatusBadge } from '../components/status-badge.js';

export const PatchbayCanvasPanel = {
  id: 'panel.patchbay',
  name: 'Patchbay / Маршрутизация',
  kind: 'panel',
  mode: 'pro',
  icon: 'PB',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store } = ctx;

    const render = () => {
      const workspace = store.get('workspace');
      const statuses = store.get('runtime.agentStatuses') || {};
      const agents = workspace.agents || [];
      const rules = [...(workspace.routingRules || [])].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

      container.innerHTML = `
        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Узлы комнаты (${agents.length})</strong>
            <button type="button" class="btn-primary" id="pb-add-agent">+ Агент</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${agents
              .map(
                (a) => `
              <div class="rack-layer">
                <div class="rack-layer-header">
                  <span><strong>@${escapeHtml(a.id)}</strong> (${escapeHtml(a.name)})</span>
                  ${renderStatusBadge({ status: statuses[a.id] || 'Standby' })}
                </div>
                <div style="font-size:11px;color:var(--text-secondary);display:flex;justify-content:space-between;align-items:center;">
                  <span>Модель: ${escapeHtml(a.modelId)}</span>
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="btn-icon" data-pb-clone-agent="${escapeHtml(a.id)}" title="A/B клонирование">Клон</button>
                    <button type="button" class="btn-icon" data-pb-del-agent="${escapeHtml(a.id)}" title="Удалить агента">✕</button>
                  </div>
                </div>
              </div>
            `
              )
              .join('') || '<div style="color:var(--text-muted);font-size:12px;">Нет добавленных агентов.</div>'}
          </div>
        </div>

        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Матрица маршрутизации (${rules.length})</strong>
            <button type="button" class="btn-secondary" id="pb-add-rule">+ Правило</button>
          </div>
          <svg width="100%" height="${Math.max(70, agents.length * 36)}" style="background:var(--bg-surface-0);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);margin-bottom:8px;">
            ${agents
              .map((a, idx) => {
                const y = 22 + idx * 32;
                return `
                  <circle cx="24" cy="${y}" r="6" fill="var(--accent-primary)"></circle>
                  <text x="38" y="${y + 4}" fill="var(--text-primary)" font-size="11" font-family="var(--font-mono)">@${escapeHtml(a.id)}</text>
                  <line x1="150" y1="${y}" x2="240" y2="${y}" stroke="var(--border-strong)" stroke-dasharray="3,3"></line>
                  <circle cx="246" cy="${y}" r="5" fill="var(--status-done)"></circle>
                `;
              })
              .join('')}
          </svg>

          <div style="display:flex;flex-direction:column;gap:6px;">
            ${rules
              .map(
                (r) => `
              <div class="rack-layer">
                <div class="rack-layer-header">
                  <label style="display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" data-pb-toggle-rule="${escapeHtml(r.id)}" ${r.enabled !== false ? 'checked' : ''} style="width:auto;" />
                    <span>[P:${r.priority}] ${escapeHtml(r.name)}</span>
                  </label>
                  <button type="button" class="btn-icon" data-pb-del-rule="${escapeHtml(r.id)}">✕</button>
                </div>
                <div style="font-size:11px;color:var(--text-secondary);">
                  Условие: <code>${escapeHtml(r.conditionType)}</code> (${escapeHtml(String(r.conditionValue || '*'))}) → Шина: <code>${escapeHtml(r.targetBus)}</code>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;

      container.querySelector('#pb-add-agent')?.addEventListener('click', () => {
        const ws = store.get('workspace');
        const idx = ws.agents.length + 1;
        const created = createAgentSchema({
          id: `agent_${idx}`,
          name: `Агент #${idx}`,
          providerId: store.get('studio.providers')?.[0]?.id || 'mock-provider',
          modelId: store.get('studio.providers')?.[0]?.models?.[0] || 'mock-gpt-4o'
        });
        store.set('workspace.agents', [...ws.agents, created]);
      });

      container.querySelectorAll('[data-pb-clone-agent]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-pb-clone-agent');
          const ws = store.get('workspace');
          const orig = ws.agents.find((a) => a.id === id);
          if (!orig) return;
          const clone = structuredClone(orig);
          clone.id = `${orig.id}_b`;
          clone.name = `${orig.name} (B)`;
          store.set('workspace.agents', [...ws.agents, clone]);
        });
      });

      container.querySelectorAll('[data-pb-del-agent]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-pb-del-agent');
          const ws = store.get('workspace');
          store.set('workspace.agents', ws.agents.filter((a) => a.id !== id));
        });
      });

      container.querySelector('#pb-add-rule')?.addEventListener('click', () => {
        const ws = store.get('workspace');
        const target = ws.agents[0]?.id ? [ws.agents[0].id] : [];
        const newRule = createRoutingRuleSchema({
          name: `Правило #${ws.routingRules.length + 1}`,
          priority: (ws.routingRules.length + 1) * 10,
          conditionType: 'mention',
          targetAgentIds: target,
          targetBus: BUS_TYPE.PUBLIC
        });
        store.set('workspace.routingRules', [...ws.routingRules, newRule]);
      });

      container.querySelectorAll('[data-pb-toggle-rule]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const id = chk.getAttribute('data-pb-toggle-rule');
          const ws = store.get('workspace');
          store.set(
            'workspace.routingRules',
            ws.routingRules.map((r) => (r.id === id ? { ...r, enabled: chk.checked } : r))
          );
        });
      });

      container.querySelectorAll('[data-pb-del-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-pb-del-rule');
          const ws = store.get('workspace');
          store.set('workspace.routingRules', ws.routingRules.filter((r) => r.id !== id));
        });
      });
    };

    store.watch('workspace.agents', render, { signal });
    store.watch('workspace.routingRules', render, { signal });
    store.watch('runtime.agentStatuses', render, { signal });
    render();
  }
};
