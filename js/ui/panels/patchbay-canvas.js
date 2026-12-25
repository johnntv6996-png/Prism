/**
 * @fileoverview Визуальный граф-конструктор узлов и матрица маршрутизации (Patchbay Canvas — ТЗ 6, 12).
 * @module ui/panels/patchbay-canvas
 */

import { createAgentSchema, createRoutingRuleSchema } from '../../domain/schemas.js';
import { escapeHtml } from '../../security/sanitizer.js';

export function mountPatchbayPanel({ container, store, workspaceRepo, signal }) {
  if (!container) return () => {};

  const render = () => {
    const ws = store.get('workspace');
    if (!ws) return;
    const agents = ws.agents || [];
    const rules = ws.routingRules || [];

    container.innerHTML = `
      <div class="panel-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="margin:0;">Узлы-агенты комнаты (${agents.length})</h4>
          <button type="button" class="btn-primary" id="pb-add-agent" style="height:26px;">+ Агент</button>
        </div>
        <div>
          ${agents
            .map(
              (a) => `
              <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <div style="font-size:12px;">
                  <strong>@${escapeHtml(a.id)}</strong> · ${escapeHtml(a.name)}<br/>
                  <span style="color:var(--text-muted);">Модель: ${escapeHtml(a.modelId)}</span>
                </div>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="btn-icon" data-clone-agent="${escapeHtml(a.id)}" title="A/B клонировать" style="height:24px;padding:0 6px;">⧉</button>
                  <button type="button" class="btn-danger" data-del-agent="${escapeHtml(a.id)}" style="height:24px;padding:0 6px;">✕</button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="panel-section">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="margin:0;">Правила маршрутизации (${rules.length})</h4>
          <button type="button" class="btn-secondary" id="pb-add-rule" style="height:26px;">+ Правило</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
          <select id="pb-rule-type">
            <option value="mention">@mention</option>
            <option value="all">@all (все)</option>
            <option value="keyword_regex">Regex / Ключевое слово</option>
            <option value="json_field">JSON-поле</option>
            <option value="step_number">Номер шага</option>
            <option value="barrier">Barrier (ожидание узлов)</option>
            <option value="manual">Ручной триггер</option>
          </select>
          <input type="text" id="pb-rule-val" placeholder="Условие (напр. critic или a,b)" />
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
          <input type="text" id="pb-rule-targets" placeholder="Цели через запятую (id агентов)" />
          <select id="pb-rule-bus">
            <option value="public">Шина: Public</option>
            <option value="internal">Шина: Internal (скрытая)</option>
          </select>
        </div>
        <div>
          ${rules
            .map(
              (r) => `
              <div class="rack-layer" style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
                <div>
                  <strong>#${r.priority} ${escapeHtml(r.name)}</strong> [${escapeHtml(r.conditionType)}]<br/>
                  <span style="color:var(--text-secondary);">→ ${(r.targetAgentIds || []).join(', ') || 'все'} (${escapeHtml(r.targetBus)})</span>
                </div>
                <button type="button" class="btn-danger" data-del-rule="${escapeHtml(r.id)}" style="height:24px;padding:0 6px;">✕</button>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    container.querySelector('#pb-add-agent')?.addEventListener('click', async () => {
      const idx = agents.length + 1;
      const nextAgent = createAgentSchema({ id: `agent_${idx}`, name: `Агент ${idx}` });
      const updated = { ...ws, agents: [...agents, nextAgent] };
      store.set('workspace', updated);
      await workspaceRepo?.save(updated);
      render();
    });

    container.querySelectorAll('[data-clone-agent]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const src = agents.find((a) => a.id === btn.dataset.cloneAgent);
        if (!src) return;
        const clone = createAgentSchema({ ...src, id: `${src.id}_b`, name: `${src.name} (B)` });
        const updated = { ...ws, agents: [...agents, clone] };
        store.set('workspace', updated);
        await workspaceRepo?.save(updated);
        render();
      });
    });

    container.querySelectorAll('[data-del-agent]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const updated = { ...ws, agents: agents.filter((a) => a.id !== btn.dataset.delAgent) };
        store.set('workspace', updated);
        await workspaceRepo?.save(updated);
        render();
      });
    });

    container.querySelector('#pb-add-rule')?.addEventListener('click', async () => {
      const conditionType = container.querySelector('#pb-rule-type').value;
      const conditionValue = container.querySelector('#pb-rule-val').value.trim();
      const targetAgentIds = container
        .querySelector('#pb-rule-targets')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const targetBus = container.querySelector('#pb-rule-bus').value;
      const newRule = createRoutingRuleSchema({
        name: `Правило ${rules.length + 1}`,
        priority: (rules.length + 1) * 10,
        conditionType,
        conditionValue,
        targetAgentIds,
        targetBus
      });
      const updated = { ...ws, routingRules: [...rules, newRule] };
      store.set('workspace', updated);
      await workspaceRepo?.save(updated);
      render();
    });

    container.querySelectorAll('[data-del-rule]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const updated = { ...ws, routingRules: rules.filter((r) => r.id !== btn.dataset.delRule) };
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

export class PatchbayCanvasPanel {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountPatchbayPanel({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
