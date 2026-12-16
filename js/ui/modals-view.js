// ==========================================
// МОДАЛЬНЫЕ ОКНА: НАСТРОЙКИ (4 ВКЛАДКИ), ПРЕВЬЮ ПРОМПТА, ЧЕКПОИНТЫ (ТЗ 8.3)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';
import { createProvider, createModel } from '../entities/provider.js';
import { createRole } from '../entities/role.js';
import { createAgent, buildAgentSystemPrompt } from '../entities/agent.js';
import { createCheckpoint } from '../entities/checkpoint.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(text, type = 'info') {
  EventBus.emit('toast', { text, type });
}

export const ModalsView = {
  activeSettingsTab: 0,

  init() {
    EventBus.on('ui:open-settings', (opts = {}) => {
      if (typeof opts.tab === 'number') this.activeSettingsTab = opts.tab;
      this.openSettingsModal(opts.editAgentId || null);
    });

    EventBus.on('ui:open-prompt-preview', (agentId) => {
      this.openPromptPreview(agentId);
    });

    EventBus.on('ui:open-add-to-room', () => {
      this.openAddToRoomModal();
    });

    EventBus.on('ui:open-checkpoints', () => {
      this.openCheckpointsModal();
    });
  },

  closeAll() {
    const host = document.getElementById('modalsHost');
    if (host) host.innerHTML = '';
  },

  createBackdrop(title, bodyHtml, footHtml = '', maxWidth = '860px') {
    const host = document.getElementById('modalsHost');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal-window" style="max-width:${maxWidth};">
        <div class="modal-head">
          <span>${esc(title)}</span>
          <button type="button" class="btn-icon" data-close>✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    `;
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-close]')) {
        wrap.remove();
      }
    });
    host.appendChild(wrap);
    return wrap;
  },

  // ==========================================
  // 1. ГЛОБАЛЬНЫЕ НАСТРОЙКИ (4 ВКЛАДКИ)
  // ==========================================
  openSettingsModal(editAgentId = null) {
    this.closeAll();
    const tabs = ['1. Провайдеры и Модели', '2. Библиотека Промптов', '3. Агенты', '4. Данные и Бэкап'];
    const wrap = this.createBackdrop('Глобальные настройки Prism', `
      <div class="modal-tabs" id="settingsModalTabs">
        ${tabs.map((t, i) => `<button type="button" class="modal-tab ${i === this.activeSettingsTab ? 'active' : ''}" data-stab="${i}">${t}</button>`).join('')}
      </div>
      <div id="settingsTabContent" style="display:flex; flex-direction:column; gap:12px;"></div>
    `, `<button type="button" class="btn btn-primary" data-close>Закрыть</button>`);

    const renderCurrent = () => {
      wrap.querySelectorAll('.modal-tab').forEach((btn, idx) => {
        btn.classList.toggle('active', idx === this.activeSettingsTab);
      });
      const target = wrap.querySelector('#settingsTabContent');
      target.innerHTML = '';
      if (this.activeSettingsTab === 0) this.renderProvidersTab(target, renderCurrent);
      else if (this.activeSettingsTab === 1) this.renderPromptsTab(target, renderCurrent);
      else if (this.activeSettingsTab === 2) this.renderAgentsTab(target, renderCurrent, editAgentId);
      else if (this.activeSettingsTab === 3) this.renderBackupTab(target, renderCurrent);
    };

    wrap.querySelector('#settingsModalTabs').onclick = (e) => {
      const btn = e.target.closest('[data-stab]');
      if (!btn) return;
      this.activeSettingsTab = Number(btn.dataset.stab);
      editAgentId = null;
      renderCurrent();
    };

    renderCurrent();
  },

  // --- ВКЛАДКА 1: ПРОВАЙДЕРЫ И МОДЕЛИ (ТЗ 3.1, 3.2) ---
  renderProvidersTab(container, refresh) {
    const provs = AppState.data.providers;
    const models = AppState.data.models;

    container.innerHTML = `
      <div class="row-group" style="justify-content:space-between;">
        <b>Провайдеры API (${provs.length})</b>
        <button type="button" class="btn btn-sm btn-primary" id="btnNewProvider">+ Добавить провайдера</button>
      </div>
      <div id="provList" style="display:flex; flex-direction:column; gap:8px;">
        ${provs.length ? provs.map(p => `
          <div class="item-card">
            <div>
              <div><b>${esc(p.name)}</b> <small class="text-muted">· таймаут ${p.timeoutSec}с</small></div>
              <div class="text-muted" style="font-size:12px;">${esc(p.baseUrl)} · Заголовков: ${(p.headers || []).length}</div>
            </div>
            <div class="row-group">
              <button type="button" class="btn btn-sm" data-edit-prov="${p.id}">✎</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-prov="${p.id}">🗑</button>
            </div>
          </div>
        `).join('') : '<div class="text-muted">Нет добавленных провайдеров.</div>'}
      </div>

      <div class="row-group" style="justify-content:space-between; margin-top:10px;">
        <b>Модели (${models.length})</b>
        <button type="button" class="btn btn-sm btn-primary" id="btnNewModel" ${!provs.length ? 'disabled' : ''}>+ Добавить модель</button>
      </div>
      <div id="modList" style="display:flex; flex-direction:column; gap:8px;">
        ${models.length ? models.map(m => {
          const p = provs.find(x => x.id === m.providerId);
          return `
            <div class="item-card">
              <div>
                <div><b>${esc(m.title)}</b> <small class="text-muted">(${esc(m.modelId)})</small></div>
                <div class="text-muted" style="font-size:12px;">Провайдер: ${esc(p?.name || '?')} · Stream: ${m.streaming ? 'Да' : 'Нет'} · Файлы: ${(m.supportedExtensions || []).join(', ')}</div>
              </div>
              <div class="row-group">
                <button type="button" class="btn btn-sm" data-edit-mod="${m.id}">✎</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-mod="${m.id}">🗑</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="text-muted">Нет добавленных моделей.</div>'}
      </div>
    `;

    container.querySelector('#btnNewProvider').onclick = () => this.openProviderEditor(null, refresh);
    container.querySelector('#btnNewModel').onclick = () => this.openModelEditor(null, refresh);

    container.querySelectorAll('[data-edit-prov]').forEach(b => {
      b.onclick = () => this.openProviderEditor(provs.find(x => x.id === b.dataset.editProv), refresh);
    });
    container.querySelectorAll('[data-del-prov]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.delProv;
        AppState.data.providers = AppState.data.providers.filter(x => x.id !== id);
        AppState.data.models = AppState.data.models.filter(m => m.providerId !== id);
        Storage.save();
        toast('Провайдер удалён', 'success');
        refresh();
      };
    });

    container.querySelectorAll('[data-edit-mod]').forEach(b => {
      b.onclick = () => this.openModelEditor(models.find(x => x.id === b.dataset.editMod), refresh);
    });
    container.querySelectorAll('[data-del-mod]').forEach(b => {
      b.onclick = () => {
        AppState.data.models = AppState.data.models.filter(x => x.id !== b.dataset.delMod);
        Storage.save();
        toast('Модель удалена', 'success');
        refresh();
      };
    });
  },
  openProviderEditor(existing, onSaved) {
    const p = existing ? structuredClone(existing) : createProvider();
    const headers = p.headers.length ? p.headers : [{ key: '', value: '' }];

    const PRESETS = {
      gemini: {
        name: 'Google Gemini',
        url: ['https:/', 'https://googleapis.com', 'v1beta', 'openai'].join('/'),
        proxy: ['https:/', 'plain-block-fd4b.johnntv6996.workers.dev', '?url='].join('/')
      },
      openrouter: {
        name: 'OpenRouter',
        url: ['https:/', 'openrouter.ai', 'api', 'v1'].join('/'),
        proxy: ''
      },
      zaiCoding: {
        name: 'Z.ai (Coding Plan)',
        url: ['https:/', 'api.z.ai', 'api', 'coding', 'paas', 'v4'].join('/'),
        proxy: ['https:/', 'plain-block-fd4b.johnntv6996.workers.dev', '?url='].join('/')
      },
      zaiStd: {
        name: 'Z.ai (Обычный)',
        url: ['https:/', 'api.z.ai', 'api', 'paas', 'v4'].join('/'),
        proxy: ['https:/', 'plain-block-fd4b.johnntv6996.workers.dev', '?url='].join('/')
      }
    };

    const modal = this.createBackdrop(existing ? 'Редактировать провайдера' : 'Новый провайдер', `
      <div class="form-group">
        <label class="form-label">Автозаполнение рабочих параметров:</label>
        <div class="row-group" id="quickBaseUrls">
          <button type="button" class="btn btn-sm" data-pkey="gemini">Google Gemini (+ Worker)</button>
          <button type="button" class="btn btn-sm" data-pkey="openrouter">OpenRouter</button>
          <button type="button" class="btn btn-sm" data-pkey="zaiCoding">Z.ai Coding (+ Worker)</button>
          <button type="button" class="btn btn-sm" data-pkey="zaiStd">Z.ai Обычный (+ Worker)</button>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Название провайдера</label>
        <input type="text" class="input" id="fProvName" value="${esc(p.name)}" />
      </div>
      <div class="form-group">
        <label class="form-label">Base URL</label>
        <input type="text" class="input" id="fProvUrl" value="${esc(p.baseUrl)}" />
      </div>
      <div class="form-group">
        <label class="form-label">CORS-прокси (Worker URL)</label>
        <input type="text" class="input" id="fProvProxy" value="${esc(p.corsProxy || '')}" />
      </div>
      <div class="form-group">
        <label class="form-label">API Key</label>
        <input type="password" class="input" id="fProvKey" value="${esc(p.apiKey)}" placeholder="AIza... или sk-..." />
      </div>
      <div class="form-group">
        <label class="form-label">Таймаут ожидания ответа (сек)</label>
        <input type="number" class="input" id="fProvTimeout" value="${p.timeoutSec}" min="5" max="300" />
      </div>
      <div class="form-group">
        <div class="row-group" style="justify-content:space-between;">
          <label class="form-label">Кастомные HTTP-заголовки (Headers)</label>
          <button type="button" class="btn btn-sm" id="btnAddHeaderRow">+ Заголовок</button>
        </div>
        <div id="headersRows" style="display:flex; flex-direction:column; gap:6px;"></div>
      </div>
    `, `
      <button type="button" class="btn" data-close>Отмена</button>
      <button type="button" class="btn btn-primary" id="btnSaveProv">Сохранить</button>
    `, '580px');

    modal.querySelector('#quickBaseUrls').onclick = (e) => {
      const btn = e.target.closest('[data-pkey]');
      if (!btn) return;
      const pr = PRESETS[btn.dataset.pkey];
      if (!pr) return;
      modal.querySelector('#fProvName').value = pr.name;
      modal.querySelector('#fProvUrl').value = pr.url;
      modal.querySelector('#fProvProxy').value = pr.proxy;
    };

    const rowsHost = modal.querySelector('#headersRows');
    const renderHeaders = () => {
      rowsHost.innerHTML = headers.map((h, idx) => `
        <div class="row-group" style="flex-wrap:nowrap;">
          <input type="text" class="input h-key" data-i="${idx}" value="${esc(h.key)}" placeholder="HTTP-Referer" />
          <input type="text" class="input h-val" data-i="${idx}" value="${esc(h.value)}" placeholder="https://..." />
          <button type="button" class="btn btn-sm btn-danger" data-del-h="${idx}">✕</button>
        </div>
      `).join('');

      rowsHost.querySelectorAll('.h-key').forEach(el => el.oninput = () => { headers[el.dataset.i].key = el.value; });
      rowsHost.querySelectorAll('.h-val').forEach(el => el.oninput = () => { headers[el.dataset.i].value = el.value; });
      rowsHost.querySelectorAll('[data-del-h]').forEach(el => {
        el.onclick = () => {
          headers.splice(Number(el.dataset.delH), 1);
          renderHeaders();
        };
      });
    };
    renderHeaders();

    modal.querySelector('#btnAddHeaderRow').onclick = () => {
      headers.push({ key: '', value: '' });
      renderHeaders();
    };

    modal.querySelector('#btnSaveProv').onclick = () => {
      const updated = createProvider({
        id: p.id,
        name: modal.querySelector('#fProvName').value,
        baseUrl: modal.querySelector('#fProvUrl').value,
        corsProxy: modal.querySelector('#fProvProxy').value,
        apiKey: modal.querySelector('#fProvKey').value,
        timeoutSec: modal.querySelector('#fProvTimeout').value,
        headers: headers.filter(h => h.key.trim())
      });
      if (!updated.baseUrl) return toast('Укажите Base URL', 'error');

      const idx = AppState.data.providers.findIndex(x => x.id === updated.id);
      if (idx >= 0) AppState.data.providers[idx] = updated;
      else AppState.data.providers.push(updated);

      Storage.save();
      toast('Провайдер сохранён', 'success');
      modal.remove();
      onSaved();
    };
  },


  openModelEditor(existing, onSaved) {
    const m = existing ? structuredClone(existing) : createModel({ providerId: AppState.data.providers[0]?.id });
    const provOpts = AppState.data.providers.map(p =>
      `<option value="${p.id}" ${p.id === m.providerId ? 'selected' : ''}>${esc(p.name)}</option>`
    ).join('');

    const modal = this.createBackdrop(existing ? 'Редактировать модель' : 'Новая модель', `
      <div class="form-group">
        <label class="form-label">Провайдер</label>
        <select class="select" id="fModProv">${provOpts}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Идентификатор модели в API (Model ID)</label>
        <input type="text" class="input" id="fModId" value="${esc(m.modelId)}" placeholder="gemini-2.5-pro / gpt-4o / glm-4-plus" />
      </div>
      <div class="form-group">
        <label class="form-label">Отображаемое название</label>
        <input type="text" class="input" id="fModTitle" value="${esc(m.title)}" placeholder="Gemini 2.5 Pro" />
      </div>
      <div class="form-group">
        <label class="form-label">Поддерживаемые форматы файлов (через запятую)</label>
        <input type="text" class="input" id="fModExts" value="${esc((m.supportedExtensions || []).join(', '))}" placeholder=".js, .html, .css, .json, .txt, .md" />
      </div>
      <label class="row-group" style="cursor:pointer;">
        <input type="checkbox" id="fModStream" ${m.streaming ? 'checked' : ''} style="width:auto;" /> Потоковая передача ответа (Streaming / SSE)
      </label>
    `, `
      <button type="button" class="btn" data-close>Отмена</button>
      <button type="button" class="btn btn-primary" id="btnSaveMod">Сохранить</button>
    `, '520px');

    modal.querySelector('#btnSaveMod').onclick = () => {
      const modelId = modal.querySelector('#fModId').value.trim();
      if (!modelId) return toast('Укажите идентификатор модели', 'error');

      const exts = modal.querySelector('#fModExts').value
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
        .map(s => (s.startsWith('.') ? s : '.' + s));

      const updated = createModel({
        id: m.id,
        providerId: modal.querySelector('#fModProv').value,
        modelId,
        title: modal.querySelector('#fModTitle').value.trim() || modelId,
        streaming: modal.querySelector('#fModStream').checked,
        supportedExtensions: exts
      });

      const idx = AppState.data.models.findIndex(x => x.id === updated.id);
      if (idx >= 0) AppState.data.models[idx] = updated;
      else AppState.data.models.push(updated);

      Storage.save();
      toast('Модель сохранена', 'success');
      modal.remove();
      onSaved();
    };
  },

  // --- ВКЛАДКА 2: БИБЛИОТЕКА ПРОМПТОВ И РОЛЕЙ (ТЗ 4.1) ---
  renderPromptsTab(container, refresh) {
    let query = '';
    let selectedCat = 'Все';

    const renderList = () => {
      const categories = ['Все', ...new Set(AppState.data.prompts.map(r => r.category || 'Общее'))];
      const filtered = AppState.data.prompts.filter(r => {
        const matchCat = selectedCat === 'Все' || (r.category || 'Общее') === selectedCat;
        const matchQ = !query || r.name.toLowerCase().includes(query) || r.corePrompt.toLowerCase().includes(query);
        return matchCat && matchQ;
      });

      container.innerHTML = `
        <div class="row-group" style="justify-content:space-between;">
          <div class="row-group" style="flex:1;">
            <input type="search" class="input" id="inpPromptSearch" value="${esc(query)}" placeholder="Поиск по промптам..." style="max-width:240px;" />
            <select class="select" id="selPromptCat" style="max-width:180px;">
              ${categories.map(c => `<option value="${esc(c)}" ${c === selectedCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="btnNewRole">+ Создать промпт</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${filtered.map(r => `
            <div class="item-card">
              <div style="flex:1; min-width:0;">
                <div><b>${esc(r.name)}</b> <span class="msg-role-tag">${esc(r.category || 'Общее')}</span></div>
                <div class="text-muted" style="font-size:12px; margin-top:4px;">${esc(r.corePrompt.slice(0, 120))}${r.corePrompt.length > 120 ? '...' : ''}</div>
              </div>
              <div class="row-group">
                <button type="button" class="btn btn-sm" data-dup-role="${r.id}" title="Дублировать">⧉</button>
                <button type="button" class="btn btn-sm" data-edit-role="${r.id}">✎</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-role="${r.id}">🗑</button>
              </div>
            </div>
          `).join('') || '<div class="text-muted">Промпты не найдены.</div>'}
        </div>
      `;

      container.querySelector('#inpPromptSearch').oninput = (e) => { query = e.target.value.toLowerCase(); renderList(); };
      container.querySelector('#selPromptCat').onchange = (e) => { selectedCat = e.target.value; renderList(); };
      container.querySelector('#btnNewRole').onclick = () => this.openRoleEditor(null, refresh);

      container.querySelectorAll('[data-dup-role]').forEach(b => {
        b.onclick = () => {
          const orig = AppState.data.prompts.find(x => x.id === b.dataset.dupRole);
          if (!orig) return;
          AppState.data.prompts.push(createRole({ ...orig, id: null, name: orig.name + ' (копия)' }));
          Storage.save();
          toast('Промпт дублирован', 'success');
          refresh();
        };
      });
      container.querySelectorAll('[data-edit-role]').forEach(b => {
        b.onclick = () => this.openRoleEditor(AppState.data.prompts.find(x => x.id === b.dataset.editRole), refresh);
      });
      container.querySelectorAll('[data-del-role]').forEach(b => {
        b.onclick = () => {
          AppState.data.prompts = AppState.data.prompts.filter(x => x.id !== b.dataset.delRole);
          Storage.save();
          toast('Промпт удалён', 'success');
          refresh();
        };
      });
    };

    renderList();
  },

  openRoleEditor(existing, onSaved) {
    const r = existing ? structuredClone(existing) : createRole();
    const modal = this.createBackdrop(existing ? 'Редактировать промпт' : 'Новый промпт в библиотеке', `
      <div class="row-group">
        <div class="form-group" style="flex:1;">
          <label class="form-label">Название роли / промпта</label>
          <input type="text" class="input" id="fRoleName" value="${esc(r.name)}" placeholder="Например: Системный Архитектор" />
        </div>
        <div class="form-group" style="width:200px;">
          <label class="form-label">Категория / папка</label>
          <input type="text" class="input" id="fRoleCat" value="${esc(r.category)}" placeholder="Разработка" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Слой 1: Ядро личности (Core Prompt)</label>
        <textarea class="textarea" id="fRoleCore" rows="5">${esc(r.corePrompt)}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label">Слой 2: Правила формата ответа (Format Rules)</label>
        <textarea class="textarea" id="fRoleFmt" rows="3">${esc(r.formatRules)}</textarea>
      </div>
    `, `
      <button type="button" class="btn" data-close>Отмена</button>
      <button type="button" class="btn btn-primary" id="btnSaveRole">Сохранить</button>
    `, '620px');

    modal.querySelector('#btnSaveRole').onclick = () => {
      const updated = createRole({
        id: r.id,
        name: modal.querySelector('#fRoleName').value,
        category: modal.querySelector('#fRoleCat').value,
        corePrompt: modal.querySelector('#fRoleCore').value,
        formatRules: modal.querySelector('#fRoleFmt').value
      });
      const idx = AppState.data.prompts.findIndex(x => x.id === updated.id);
      if (idx >= 0) AppState.data.prompts[idx] = updated;
      else AppState.data.prompts.push(updated);

      Storage.save();
      toast('Промпт сохранён', 'success');
      modal.remove();
      onSaved();
    };
  },

  // --- ВКЛАДКА 3: КОНСТРУКТОР АГЕНТОВ (ТЗ 4.2, 4.3, 5.1) ---
  renderAgentsTab(container, refresh, autoEditId = null) {
    const agents = AppState.data.agents;
    const models = AppState.data.models;

    container.innerHTML = `
      <div class="row-group" style="justify-content:space-between;">
        <b>Агенты (ИИ-участники: ${agents.length})</b>
        <button type="button" class="btn btn-sm btn-primary" id="btnNewAgent" ${!models.length ? 'disabled' : ''}>+ Создать Агента</button>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${agents.length ? agents.map(a => {
          const mod = models.find(m => m.id === a.modelId);
          const role = AppState.data.prompts.find(r => r.id === a.roleId);
          return `
            <div class="item-card">
              <div>
                <div><b>@${esc(a.name)}</b> <span class="msg-role-tag">${esc(role?.name || 'Своя роль')}</span></div>
                <div class="text-muted" style="font-size:12px;">Модель: ${esc(mod?.title || '?')} · Запросов в сессии: ${a.stats.requestsUsed}${a.limits.sessionBudget ? '/' + a.limits.sessionBudget : ''} · Токенов: ~${a.stats.tokensUsed}</div>
              </div>
              <div class="row-group">
                <button type="button" class="btn btn-sm" data-prev-ag="${a.id}" title="Предпросмотр 4-слойного промпта">👁 Промпт</button>
                <button type="button" class="btn btn-sm" data-rst-ag="${a.id}" title="Сбросить счётчики сессии">↺</button>
                <button type="button" class="btn btn-sm" data-edit-ag="${a.id}">✎</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-ag="${a.id}">🗑</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="text-muted">Сначала добавьте модель на 1-й вкладке, затем создайте Агента.</div>'}
      </div>
    `;

    container.querySelector('#btnNewAgent').onclick = () => this.openAgentEditor(null, refresh);
    container.querySelectorAll('[data-prev-ag]').forEach(b => b.onclick = () => this.openPromptPreview(b.dataset.prevAg));
    container.querySelectorAll('[data-rst-ag]').forEach(b => {
      b.onclick = () => {
        const ag = agents.find(x => x.id === b.dataset.rstAg);
        if (ag) {
          ag.stats.requestsUsed = 0;
          ag.stats.tokensUsed = 0;
          Storage.save();
          EventBus.emit('room:updated');
          toast(`Счётчики @${ag.name} сброшены`, 'success');
          refresh();
        }
      };
    });
    container.querySelectorAll('[data-edit-ag]').forEach(b => {
      b.onclick = () => this.openAgentEditor(agents.find(x => x.id === b.dataset.editAg), refresh);
    });
    container.querySelectorAll('[data-del-ag]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.delAg;
        AppState.data.agents = AppState.data.agents.filter(x => x.id !== id);
        AppState.data.room.participants = AppState.data.room.participants.filter(p => p.agentId !== id);
        Storage.save();
        EventBus.emit('room:updated');
        toast('Агент удалён', 'success');
        refresh();
      };
    });

    if (autoEditId) {
      const target = agents.find(x => x.id === autoEditId);
      if (target) this.openAgentEditor(target, refresh);
    }
  },
  openAgentEditor(existing, onSaved) {
    const a = existing ? structuredClone(existing) : createAgent({
      modelId: AppState.data.models[0]?.id || '',
      roleId: AppState.data.prompts[0]?.id || ''
    });

    const modOpts = AppState.data.models.map(m =>
      `<option value="${m.id}" ${m.id === a.modelId ? 'selected' : ''}>${esc(m.title)}</option>`
    ).join('');
    const fbOpts = `<option value="">— Без резервной модели —</option>` + AppState.data.models.map(m =>
      `<option value="${m.id}" ${m.id === a.fallbackModelId ? 'selected' : ''}>${esc(m.title)}</option>`
    ).join('');
    const roleOpts = `<option value="">— Свой кастомный промпт —</option>` + AppState.data.prompts.map(r =>
      `<option value="${r.id}" ${r.id === a.roleId ? 'selected' : ''}>[${esc(r.category)}] ${esc(r.name)}</option>`
    ).join('');

    const modal = this.createBackdrop(existing ? `Настройка Агента @${a.name}` : 'Новый Агент', `
      <div class="row-group">
        <div class="form-group" style="flex:1;">
          <label class="form-label">Имя в чате (для @упоминаний, без пробелов)</label>
          <input type="text" class="input" id="fAgName" value="${esc(a.name)}" placeholder="Архитектор" />
        </div>
        <div class="form-group" style="flex:1;">
          <label class="form-label">Основная модель</label>
          <select class="select" id="fAgModel">${modOpts}</select>
        </div>
      </div>

      <div class="row-group">
        <div class="form-group" style="flex:1;">
          <label class="form-label">Резервная модель (Fallback при сбое / 429)</label>
          <select class="select" id="fAgFallback">${fbOpts}</select>
        </div>
        <div class="form-group" style="flex:1;">
          <label class="form-label">Пресет роли из библиотеки</label>
          <select class="select" id="fAgRole">${roleOpts}</select>
        </div>
      </div>

      <div class="form-group">
        <div class="row-group" style="justify-content:space-between;">
          <label class="form-label">Индивидуальный Core Prompt (если пусто — берётся из пресета)</label>
          <button type="button" class="btn btn-sm" id="btnSaveCustomToLib">💾 Сохранить в библиотеку</button>
        </div>
        <textarea class="textarea" id="fAgCore" rows="3">${esc(a.customCorePrompt)}</textarea>
      </div>

      <div class="form-group">
        <label class="form-label">Индивидуальные правила формата (Format Rules)</label>
        <textarea class="textarea" id="fAgFmt" rows="2">${esc(a.customFormatRules)}</textarea>
      </div>

      <b style="font-size:13px; margin-top:4px;">Индивидуальные лимиты и память (ТЗ 5.1)</b>
      <div class="row-group">
        <div class="form-group" style="flex:1; min-width:140px;">
          <label class="form-label">Мягкий лимит слов (0 = нет)</label>
          <input type="number" class="input" id="fLimWords" value="${a.limits.softWordsLimit}" min="0" />
        </div>
        <div class="form-group" style="flex:1; min-width:140px;">
          <label class="form-label">Жёсткий max_tokens (0 = авто)</label>
          <input type="number" class="input" id="fLimTokens" value="${a.limits.maxTokens}" min="0" />
        </div>
        <div class="form-group" style="flex:1; min-width:140px;">
          <label class="form-label">Задержка Cooldown (сек)</label>
          <input type="number" class="input" id="fLimCool" value="${a.limits.cooldownSec}" min="0" />
        </div>
      </div>

      <div class="row-group">
        <div class="form-group" style="flex:1; min-width:140px;">
          <label class="form-label">Макс. выступлений в раунде</label>
          <input type="number" class="input" id="fLimTurns" value="${a.limits.maxTurnsPerRound}" min="1" max="20" />
        </div>
        <div class="form-group" style="flex:1; min-width:140px;">
          <label class="form-label">Бюджет запросов на сессию (0 = ∞)</label>
          <input type="number" class="input" id="fLimBudget" value="${a.limits.sessionBudget}" min="0" />
        </div>
      </div>

      <div class="row-group">
        <div class="form-group" style="flex:1;">
          <label class="form-label">Изоляция памяти в комнате</label>
          <select class="select" id="fLimMemMode">
            <option value="full" ${a.limits.memoryMode === 'full' ? 'selected' : ''}>Полный доступ (в пределах окна комнаты)</option>
            <option value="window" ${a.limits.memoryMode === 'window' ? 'selected' : ''}>Персональное окно (последние N сообщений)</option>
            <option value="last_msg" ${a.limits.memoryMode === 'last_msg' ? 'selected' : ''}>Только последнее сообщение собеседника</option>
            <option value="user_only" ${a.limits.memoryMode === 'user_only' ? 'selected' : ''}>Только сообщения Пользователя</option>
          </select>
        </div>
        <div class="form-group" style="width:140px;">
          <label class="form-label">Окно N сообщений</label>
          <input type="number" class="input" id="fLimWinN" value="${a.limits.memoryWindowN}" min="1" max="100" />
        </div>
      </div>

      <label class="row-group" style="cursor:pointer;">
        <input type="checkbox" id="fLimPriv" ${a.limits.includePrivateChat ? 'checked' : ''} style="width:auto;" />
        Учитывать контекст личного диалога (ЛС) при ответах в общей комнате
      </label>
    `, `
      <button type="button" class="btn" id="btnPreviewInside" style="margin-right:auto;">👁 Итоговый промпт</button>
      <button type="button" class="btn" data-close>Отмена</button>
      <button type="button" class="btn btn-primary" id="btnSaveAgent">Сохранить Агента</button>
    `, '700px');

    const collectAgent = () => createAgent({
      id: a.id,
      name: modal.querySelector('#fAgName').value || 'Агент',
      modelId: modal.querySelector('#fAgModel').value,
      fallbackModelId: modal.querySelector('#fAgFallback').value,
      roleId: modal.querySelector('#fAgRole').value,
      customCorePrompt: modal.querySelector('#fAgCore').value,
      customFormatRules: modal.querySelector('#fAgFmt').value,
      limits: {
        softWordsLimit: modal.querySelector('#fLimWords').value,
        maxTokens: modal.querySelector('#fLimTokens').value,
        cooldownSec: modal.querySelector('#fLimCool').value,
        maxTurnsPerRound: modal.querySelector('#fLimTurns').value,
        sessionBudget: modal.querySelector('#fLimBudget').value,
        memoryMode: modal.querySelector('#fLimMemMode').value,
        memoryWindowN: modal.querySelector('#fLimWinN').value,
        includePrivateChat: modal.querySelector('#fLimPriv').checked
      },
      stats: a.stats
    });

    modal.querySelector('#btnSaveCustomToLib').onclick = () => {
      const core = modal.querySelector('#fAgCore').value.trim();
      if (!core) return toast('Введите текст кастомного промпта', 'error');
      const role = createRole({
        name: `Промпт @${modal.querySelector('#fAgName').value.trim() || 'Агента'}`,
        category: 'Пользовательские',
        corePrompt: core,
        formatRules: modal.querySelector('#fAgFmt').value.trim()
      });
      AppState.data.prompts.push(role);
      Storage.save();
      toast(`Сохранено в библиотеку: ${role.name}`, 'success');
    };

    modal.querySelector('#btnPreviewInside').onclick = () => {
      const draft = collectAgent();
      const fullText = buildAgentSystemPrompt(draft, {
        roles: AppState.data.prompts,
        roomParticipants: AppState.data.room.participants,
        allAgents: AppState.data.agents,
        judgeId: AppState.data.room.judgeId,
        smartPin: AppState.data.room.smartPin
      });
      this.createBackdrop(`4-слойный промпт для @${draft.name}`, `<pre style="white-space:pre-wrap; font-family:var(--font-mono); font-size:12.5px; background:var(--bg-surface); padding:12px; border-radius:10px;">${esc(fullText)}</pre>`, `<button type="button" class="btn btn-primary" data-close>Понятно</button>`, '680px');
    };

    modal.querySelector('#btnSaveAgent').onclick = () => {
      const updated = collectAgent();
      const idx = AppState.data.agents.findIndex(x => x.id === updated.id);
      if (idx >= 0) AppState.data.agents[idx] = updated;
      else AppState.data.agents.push(updated);

      Storage.save();
      EventBus.emit('room:updated');
      toast(`Агент @${updated.name} сохранён`, 'success');
      modal.remove();
      onSaved();
    };
  },
  openPromptPreview(agentId) {
    const agent = AppState.data.agents.find(a => a.id === agentId);
    if (!agent) return;
    const fullText = buildAgentSystemPrompt(agent, {
      roles: AppState.data.prompts,
      roomParticipants: AppState.data.room.participants,
      allAgents: AppState.data.agents,
      judgeId: AppState.data.room.judgeId,
      smartPin: AppState.data.room.smartPin
    });
    this.createBackdrop(`Итоговый промпт @${agent.name} (4 слоя + Закреп)`, `
      <pre style="white-space:pre-wrap; font-family:var(--font-mono); font-size:12.5px; background:var(--bg-surface); padding:12px; border-radius:10px;">${esc(fullText)}</pre>
    `, `<button type="button" class="btn btn-primary" data-close>Закрыть</button>`, '680px');
  },

  // --- ВКЛАДКА 4: ДАННЫЕ И ГРАНУЛЯРНЫЙ БЭКАП (ТЗ 1.3, 8.3) ---
  renderBackupTab(container, refresh) {
    container.innerHTML = `
      <div class="item-card" style="flex-direction:column; align-items:stretch;">
        <b>Гранулярный Экспорт в JSON</b>
        <div class="row-group">
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="exProv" checked style="width:auto;" /> Провайдеры и ключи</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="exPrompts" checked style="width:auto;" /> Библиотека промптов</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="exAgents" checked style="width:auto;" /> Агенты</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="exRoom" checked style="width:auto;" /> Комната и чекпоинты</label>
        </div>
        <div>
          <button type="button" class="btn btn-primary" id="btnDoExport">📥 Скачать JSON бэкап</button>
        </div>
      </div>

      <div class="item-card" style="flex-direction:column; align-items:stretch;">
        <b>Гранулярный Импорт из JSON</b>
        <div class="row-group">
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="imProv" checked style="width:auto;" /> Провайдеры и ключи</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="imPrompts" checked style="width:auto;" /> Библиотека промптов</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="imAgents" checked style="width:auto;" /> Агенты</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="imRoom" checked style="width:auto;" /> Комната и чекпоинты</label>
        </div>
        <div class="row-group">
          <select class="select" id="imMode" style="max-width:260px;">
            <option value="merge">Объединить (добавить к текущим)</option>
            <option value="replace">Заменить текущие данные</option>
          </select>
          <button type="button" class="btn" id="btnDoImport">📤 Выбрать файл .json</button>
          <input type="file" id="inpImportFile" accept=".json" hidden />
        </div>
      </div>

      <div class="item-card">
        <div>
          <b>Полная очистка хранилища</b>
          <div class="text-muted" style="font-size:12px;">Удалить все настройки, ключи, агентов и переписку</div>
        </div>
        <button type="button" class="btn btn-danger" id="btnClearStorage">🗑 Очистить всё</button>
      </div>
    `;

    container.querySelector('#btnDoExport').onclick = () => {
      Storage.exportJson({
        providers: container.querySelector('#exProv').checked,
        prompts: container.querySelector('#exPrompts').checked,
        agents: container.querySelector('#exAgents').checked,
        room: container.querySelector('#exRoom').checked
      });
      toast('Файл бэкапа сформирован', 'success');
    };

    const fileInp = container.querySelector('#inpImportFile');
    container.querySelector('#btnDoImport').onclick = () => fileInp.click();
    fileInp.onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        await Storage.importJson(f, container.querySelector('#imMode').value, {
          providers: container.querySelector('#imProv').checked,
          prompts: container.querySelector('#imPrompts').checked,
          agents: container.querySelector('#imAgents').checked,
          room: container.querySelector('#imRoom').checked
        });
        toast('Данные успешно импортированы', 'success');
        refresh();
      } catch (err) {
        toast(`Ошибка импорта: ${err.message}`, 'error');
      } finally {
        fileInp.value = '';
      }
    };

    container.querySelector('#btnClearStorage').onclick = () => {
      if (!confirm('Точно удалить все данные Prism из браузера?')) return;
      Storage.clearAll();
      toast('Хранилище очищено', 'success');
      refresh();
    };
  },

  // ==========================================
  // 2. МОДАЛКА ДОБАВЛЕНИЯ ИИ В КОМНАТУ (ТЗ 6.1)
  // ==========================================
  openAddToRoomModal() {
    const inRoom = new Set(AppState.data.room.participants.map(p => p.agentId));
    const available = AppState.data.agents.filter(a => !inRoom.has(a.id));

    const modal = this.createBackdrop('Добавить ИИ в общую комнату', `
      ${available.length ? available.map(a => {
        const mod = AppState.data.models.find(m => m.id === a.modelId);
        return `
          <div class="item-card">
            <div>
              <b>@${esc(a.name)}</b>
              <div class="text-muted" style="font-size:12px;">${esc(mod?.title || 'Модель не задана')}</div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-add-ag="${a.id}">+ Добавить</button>
          </div>
        `;
      }).join('') : '<div class="text-muted">Все созданные агенты уже в комнате или ещё не созданы в Настройках.</div>'}
    `, `
      <button type="button" class="btn" id="btnGoCreateAgent" style="margin-right:auto;">⚙️ Конструктор Агентов</button>
      <button type="button" class="btn btn-primary" data-close>Готово</button>
    `, '520px');

    modal.querySelector('#btnGoCreateAgent').onclick = () => {
      modal.remove();
      this.activeSettingsTab = 2;
      this.openSettingsModal(null);
    };

    modal.querySelectorAll('[data-add-ag]').forEach(btn => {
      btn.onclick = () => {
        AppState.data.room.participants.push({ agentId: btn.dataset.addAg, status: 'active' });
        Storage.save();
        EventBus.emit('room:updated');
        btn.disabled = true;
        btn.textContent = '✓ В комнате';
      };
    });
  },

  // ==========================================
  // 3. МОДАЛКА ЧЕКПОИНТОВ И ОТКАТА (ТЗ 7.2)
  // ==========================================
  openCheckpointsModal() {
    const list = AppState.data.room.checkpoints;
    const modal = this.createBackdrop('История вех — Чекпоинты', `
      <div class="row-group" style="flex-wrap:nowrap;">
        <input type="text" class="input" id="inpNewCpTitle" placeholder="Название новой вехи (например: Утвердили архитектуру)" style="flex:1;" />
        <button type="button" class="btn btn-primary" id="btnCreateCp">+ Зафиксировать</button>
      </div>
      <div id="cpList" style="display:flex; flex-direction:column; gap:8px;">
        ${list.length ? list.map(cp => `
          <div class="item-card">
            <div style="flex:1; min-width:0;">
              <div><b>🚩 ${esc(cp.title)}</b> <small class="text-muted">· ${cp.time}</small></div>
              ${cp.summary ? `<div class="text-muted" style="font-size:12px; margin-top:3px;">${esc(cp.summary)}</div>` : ''}
            </div>
            <div class="row-group">
              <button type="button" class="btn btn-sm" data-rb-cp="${cp.id}">⏪ Откатиться к точке</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-cp="${cp.id}">🗑</button>
            </div>
          </div>
        `).join('') : '<div class="text-muted">Чекпоинтов пока нет. Фиксируйте ключевые этапы обсуждения, чтобы можно было вернуться к ним.</div>'}
      </div>
    `, `<button type="button" class="btn btn-primary" data-close>Закрыть</button>`, '620px');

    modal.querySelector('#btnCreateCp').onclick = () => {
      const title = modal.querySelector('#inpNewCpTitle').value.trim() || `Веха #${list.length + 1}`;
      const msgs = AppState.data.room.messages.filter(m => !m.isArchived);
      const lastMsg = msgs[msgs.length - 1] || null;
      const cp = createCheckpoint({
        title,
        summary: lastMsg ? `Последняя реплика (${lastMsg.authorName}): ${lastMsg.content.slice(0, 90)}...` : 'Начало диалога',
        messageId: lastMsg ? lastMsg.id : null
      });
      AppState.data.room.checkpoints.unshift(cp);
      Storage.save();
      toast(`Чекпоинт «${title}» создан`, 'success');
      modal.remove();
      this.openCheckpointsModal();
    };

    modal.querySelectorAll('[data-rb-cp]').forEach(btn => {
      btn.onclick = () => {
        const cp = AppState.data.room.checkpoints.find(x => x.id === btn.dataset.rbCp);
        if (!cp) return;
        if (!confirm(`Откатить переписку к чекпоинту «${cp.title}»? Все сообщения после этой точки будут удалены.`)) return;

        if (!cp.messageId) {
          AppState.data.room.messages = [];
        } else {
          const idx = AppState.data.room.messages.findIndex(m => m.id === cp.messageId);
          if (idx >= 0) {
            AppState.data.room.messages = AppState.data.room.messages.slice(0, idx + 1);
          }
        }
        Storage.save();
        EventBus.emit('room:messages-changed');
        toast(`Откат к «${cp.title}» выполнен`, 'success');
        modal.remove();
      };
    });

    modal.querySelectorAll('[data-del-cp]').forEach(btn => {
      btn.onclick = () => {
        AppState.data.room.checkpoints = AppState.data.room.checkpoints.filter(x => x.id !== btn.dataset.delCp);
        Storage.save();
        modal.remove();
        this.openCheckpointsModal();
      };
    });
  }
};

