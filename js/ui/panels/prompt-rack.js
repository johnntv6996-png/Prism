/**
 * @fileoverview Модульный конструктор системной инструкции агента (Prompt Rack — ТЗ 6).
 * @module ui/panels/prompt-rack
 */

import { compileAgentSystemPrompt } from '../../domain/prompt-compiler.js';
import { escapeHtml } from '../../security/sanitizer.js';

export function mountPromptRackPanel({ container, store, workspaceRepo, signal }) {
  if (!container) return () => {};
  let selectedAgentId = null;

  const render = () => {
    const ws = store.get('workspace');
    if (!ws || !ws.agents?.length) {
      container.innerHTML = '<div style="padding:12px;color:var(--text-muted);">Нет агентов в комнате.</div>';
      return;
    }
    if (!selectedAgentId || !ws.agents.some((a) => a.id === selectedAgentId)) {
      selectedAgentId = ws.agents[0].id;
    }
    const agent = ws.agents.find((a) => a.id === selectedAgentId);
    const layers = agent.promptLayers || [];
    const preview = compileAgentSystemPrompt({ agent, workspace: ws, mode: 'pro' });

    container.innerHTML = `
      <div class="panel-section">
        <label style="font-size:12px;color:var(--text-secondary);">Агент:</label>
        <select id="pr-agent-select" style="margin:4px 0 8px;">
          ${ws.agents.map((a) => `<option value="${escapeHtml(a.id)}" ${a.id === agent.id ? 'selected' : ''}>${escapeHtml(a.name)} (@${escapeHtml(a.id)})</option>`).join('')}
        </select>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong>Слои Prompt Rack (${layers.length})</strong>
          <button type="button" class="btn-secondary" id="pr-add-layer" style="height:24px;padding:0 8px;">+ Слой</button>
        </div>
        <div id="pr-layers">
          ${layers
            .map(
              (l, idx) => `
              <div class="rack-layer ${l.enabled === false ? 'is-disabled' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <label style="font-size:12px;font-weight:600;">
                    <input type="checkbox" data-toggle-layer="${idx}" ${l.enabled !== false ? 'checked' : ''} />
                    ${escapeHtml(l.title || `Слой ${idx + 1}`)}
                  </label>
                  <button type="button" class="btn-danger" data-del-layer="${idx}" style="height:20px;padding:0 6px;">✕</button>
                </div>
                <textarea class="code-input" rows="2" data-edit-layer="${idx}">${escapeHtml(l.content || '')}</textarea>
              </div>
            `
            )
            .join('')}
        </div>
        <button type="button" class="btn-primary" id="pr-save" style="width:100%;margin-top:6px;">Сохранить промпт</button>
      </div>

      <div class="panel-section">
        <h4 style="margin:0 0 6px;">Живой предпросмотр скомпилированного стека</h4>
        <pre style="font-size:11px;background:var(--bg-canvas);padding:8px;border-radius:4px;white-space:pre-wrap;">${escapeHtml(preview)}</pre>
      </div>
    `;

    container.querySelector('#pr-agent-select')?.addEventListener('change', (e) => {
      selectedAgentId = e.target.value;
      render();
    });

    container.querySelector('#pr-add-layer')?.addEventListener('click', async () => {
      const nextLayers = [...layers, { id: `layer-${Date.now()}`, title: 'Новый слой', enabled: true, content: '' }];
      const nextAgents = ws.agents.map((a) => (a.id === agent.id ? { ...a, promptLayers: nextLayers } : a));
      const updated = { ...ws, agents: nextAgents };
      store.set('workspace', updated);
      await workspaceRepo?.save(updated);
      render();
    });

    container.querySelectorAll('[data-del-layer]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.delLayer);
        const nextLayers = layers.filter((_, i) => i !== idx);
        const nextAgents = ws.agents.map((a) => (a.id === agent.id ? { ...a, promptLayers: nextLayers } : a));
        const updated = { ...ws, agents: nextAgents };
        store.set('workspace', updated);
        await workspaceRepo?.save(updated);
        render();
      });
    });

    container.querySelector('#pr-save')?.addEventListener('click', async () => {
      const updatedLayers = layers.map((l, idx) => {
        const chk = container.querySelector(`[data-toggle-layer="${idx}"]`);
        const txt = container.querySelector(`[data-edit-layer="${idx}"]`);
        return { ...l, enabled: chk ? chk.checked : true, content: txt ? txt.value : l.content };
      });
      const nextAgents = ws.agents.map((a) => (a.id === agent.id ? { ...a, promptLayers: updatedLayers } : a));
      const updated = { ...ws, agents: nextAgents };
      store.set('workspace', updated);
      await workspaceRepo?.save(updated);
      render();
    });
  };

  render();
  const cleanup = () => {};
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class PromptRackPanel {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountPromptRackPanel({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
