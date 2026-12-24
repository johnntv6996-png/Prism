/**
 * @fileoverview Модульный конструктор системной инструкции агента (Prompt Rack — ТЗ 6).
 * Поддерживает слои (Персона, Правила, Переменные, Выходной формат), живой предпросмотр,
 * версионирование последних 10 ревизий и выбор выходного контракта (text/json/code/verdict).
 * @module ui/panels/prompt-rack
 */

import { compileAgentPrompt } from '../../domain/prompt-compiler.js';
import { escapeHtml } from '../../security/sanitizer.js';

export const PromptRackPanel = {
  id: 'panel.promptRack',
  name: 'Prompt Rack',
  kind: 'panel',
  mode: 'pro',
  icon: 'PR',
  coreApiVersion: '1.0',

  mount(container, ctx, signal) {
    const { store } = ctx;
    let selectedAgentId = null;

    const render = () => {
      const workspace = store.get('workspace');
      const agents = workspace.agents || [];
      if (agents.length === 0) {
        container.innerHTML = '<div class="panel-section" style="color:var(--text-muted);">Добавьте агента в Patchbay для настройки Prompt Rack.</div>';
        return;
      }

      if (!selectedAgentId || !agents.some((a) => a.id === selectedAgentId)) {
        selectedAgentId = agents[0].id;
      }

      const agent = agents.find((a) => a.id === selectedAgentId);
      const preview = compileAgentPrompt({
        agent,
        mode: 'pro',
        contextVars: {
          ...(workspace.variables || {}),
          room_topic: workspace.name || '',
          user_input: '(пример запроса пользователя)',
          last_agent_output: '(ответ предыдущего шага)'
        }
      });

      container.innerHTML = `
        <div class="panel-section" style="display:flex;flex-direction:column;gap:8px;">
          <label>
            <span style="font-size:11px;color:var(--text-secondary);">Редактируемый агент</span>
            <select id="pr-agent-select">
              ${agents
                .map(
                  (a) =>
                    `<option value="${escapeHtml(a.id)}" ${a.id === agent.id ? 'selected' : ''}>${escapeHtml(
                      a.name
                    )} (@${escapeHtml(a.id)})</option>`
                )
                .join('')}
            </select>
          </label>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <label>
              <span style="font-size:11px;color:var(--text-secondary);">Контракт выхода</span>
              <select id="pr-contract-format">
                ${['text', 'json', 'code', 'verdict']
                  .map(
                    (fmt) =>
                      `<option value="${fmt}" ${agent.outputContract?.format === fmt ? 'selected' : ''}>${fmt.toUpperCase()}</option>`
                  )
                  .join('')}
              </select>
            </label>
            <label style="display:flex;align-items:flex-end;gap:6px;padding-bottom:6px;">
              <input type="checkbox" id="pr-auto-repair" ${agent.outputContract?.autoRepair ? 'checked' : ''} style="width:auto;" />
              <span style="font-size:12px;">Авто-исправление (1x)</span>
            </label>
          </div>
        </div>

        <div class="panel-section">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong>Слои Prompt Rack (${agent.promptRack.length})</strong>
            <div style="display:flex;gap:4px;">
              <button type="button" class="btn-secondary" id="pr-save-rev" title="Сохранить ревизию">Сохранить ревизию</button>
              <button type="button" class="btn-primary" id="pr-add-layer">+ Слой</button>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${agent.promptRack
              .map(
                (layer) => `
              <div class="rack-layer">
                <div class="rack-layer-header">
                  <label style="display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" data-pr-layer-toggle="${escapeHtml(layer.id)}" ${layer.enabled !== false ? 'checked' : ''} style="width:auto;" />
                    <strong>${escapeHtml(layer.title)}</strong>
                  </label>
                  <button type="button" class="btn-icon" data-pr-layer-del="${escapeHtml(layer.id)}">✕</button>
                </div>
                <textarea rows="3" data-pr-layer-text="${escapeHtml(layer.id)}" style="font-family:var(--font-mono);font-size:12px;">${escapeHtml(
                  layer.content
                )}</textarea>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="panel-section">
          <strong>Живой предпросмотр скомпилированного промпта</strong>
          <pre style="margin-top:6px;padding:8px;background:var(--bg-surface-0);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);font-size:11px;white-space:pre-wrap;max-height:180px;overflow-y:auto;">${escapeHtml(
            preview.compiledPrompt || '(пусто)'
          )}</pre>
        </div>
      `;

      const updateAgent = (updater) => {
        const ws = store.get('workspace');
        store.set(
          'workspace.agents',
          ws.agents.map((a) => (a.id === agent.id ? updater(structuredClone(a)) : a))
        );
      };

      container.querySelector('#pr-agent-select')?.addEventListener('change', (e) => {
        selectedAgentId = e.target.value;
        render();
      });

      container.querySelector('#pr-contract-format')?.addEventListener('change', (e) => {
        updateAgent((a) => {
          a.outputContract.format = e.target.value;
          return a;
        });
      });

      container.querySelector('#pr-auto-repair')?.addEventListener('change', (e) => {
        updateAgent((a) => {
          a.outputContract.autoRepair = Boolean(e.target.checked);
          return a;
        });
      });

      container.querySelector('#pr-add-layer')?.addEventListener('click', () => {
        updateAgent((a) => {
          a.promptRack.push({
            id: `layer-${Date.now()}`,
            type: 'custom',
            title: `Слой #${a.promptRack.length + 1}`,
            content: 'Дополнительная инструкция с переменными {{date}}',
            enabled: true
          });
          return a;
        });
      });

      container.querySelector('#pr-save-rev')?.addEventListener('click', () => {
        updateAgent((a) => {
          const revs = Array.isArray(a.promptRevisions) ? a.promptRevisions : [];
          revs.push({
            savedAt: Date.now(),
            promptRack: structuredClone(a.promptRack)
          });
          a.promptRevisions = revs.slice(-10);
          return a;
        });
      });

      container.querySelectorAll('[data-pr-layer-toggle]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const lid = chk.getAttribute('data-pr-layer-toggle');
          updateAgent((a) => {
            const l = a.promptRack.find((x) => x.id === lid);
            if (l) l.enabled = chk.checked;
            return a;
          });
        });
      });

      container.querySelectorAll('[data-pr-layer-text]').forEach((ta) => {
        ta.addEventListener('change', () => {
          const lid = ta.getAttribute('data-pr-layer-text');
          updateAgent((a) => {
            const l = a.promptRack.find((x) => x.id === lid);
            if (l) l.content = ta.value;
            return a;
          });
        });
      });

      container.querySelectorAll('[data-pr-layer-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const lid = btn.getAttribute('data-pr-layer-del');
          updateAgent((a) => {
            a.promptRack = a.promptRack.filter((x) => x.id !== lid);
            return a;
          });
        });
      });
    };

    store.watch('workspace.agents', render, { signal });
    render();
  }
};
