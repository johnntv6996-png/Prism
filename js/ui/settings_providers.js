import { Storage } from '../core/storage.js';
import { PROVIDER_PRESETS } from '../core/presets.js';
import { KeyRotator } from '../services/key_rotator.js';
import { fetchModelsList, pingProviderKeys } from '../services/model_loader.js';
import { escapeHtml } from './dom.js';

const cachedModels = {};
const manualMode = {};

export function renderProvidersAccordion() {
  return `
    <details class="acc-block" open>
      <summary class="acc-head">1. Провайдеры и пулы ключей (${Storage.state.providers.length})</summary>
      <div class="acc-body">
        <div class="row-group">
          <input type="text" id="inpCorsProxy" value="${escapeHtml(Storage.state.corsProxy)}" placeholder="URL Cloudflare Worker (для обхода CORS у Z.ai)" style="flex:1;" />
        </div>
        <div class="row-group" style="margin-top:4px;">
          <button class="small primary" id="btnAddEmptyProv">+ Пустой шаблон</button>
          <select id="presetProvSelect" style="width:auto;">
            <option value="">⚡ Из пресета...</option>
            <option value="zai">Z.ai (GLM)</option>
            <option value="gemini">Google Gemini (VPN)</option>
            <option value="openrouter">OpenRouter</option>
            <option value="groq">Groq Cloud</option>
          </select>
        </div>
        <div id="providersList" style="display:flex; flex-direction:column; gap:10px; margin-top:8px;">
          ${Storage.state.providers.map((p, idx) => renderCard(p, idx)).join('')}
        </div>
      </div>
    </details>
  `;
}

function renderCard(p, idx) {
  const models = cachedModels[p.id] || (p.model ? [p.model] : []);
  const isManual = !!manualMode[p.id];
  const dots = (p.apiKeys || []).map((_, k) => `<span class="dot ${KeyRotator.status(p.id, k)}"></span>`).join(' ');

  const modelField = isManual
    ? `<input type="text" class="p-model-val" data-idx="${idx}" value="${escapeHtml(p.model)}" placeholder="Model ID вручную" style="flex:1;" />`
    : `<select class="p-model-val" data-idx="${idx}" style="flex:1;">
         ${models.length ? models.map((m) => `<option value="${escapeHtml(m)}" ${m === p.model ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('') : '<option value="">-- Нажмите «Модели» --</option>'}
       </select>`;

  return `
    <div style="background:var(--bg-main); border:1px solid var(--border); border-radius:10px; padding:10px; display:flex; flex-direction:column; gap:6px;">
      <div class="row-group" style="justify-content:space-between;">
        <label class="row-group">
          <input type="checkbox" class="p-enabled" data-idx="${idx}" ${p.enabled !== false ? 'checked' : ''} style="width:auto;" />
          <b>${escapeHtml(p.title)}</b>
        </label>
        <div class="row-group">
          ${dots}
          <button class="small btn-p-dup" data-idx="${idx}">Копия</button>
          <button class="small danger btn-p-del" data-idx="${idx}">✕</button>
        </div>
      </div>
      <input type="text" class="p-title" data-idx="${idx}" value="${escapeHtml(p.title)}" placeholder="Имя шаблона" />
      <input type="text" class="p-url" data-idx="${idx}" value="${escapeHtml(p.baseUrl)}" placeholder="Base URL" />
      <div class="row-group">
        ${modelField}
        <button class="small btn-fetch-models" data-idx="${idx}">🔄 Модели</button>
        <button class="small btn-toggle-manual" data-idx="${idx}">✏️</button>
      </div>
      <textarea class="p-keys" data-idx="${idx}" rows="2" placeholder="API-ключи (через запятую или с новой строки)">${escapeHtml((p.apiKeys || []).join('\n'))}</textarea>
      <div class="row-group" style="justify-content:space-between;">
        <div class="row-group">
          <button class="small btn-test-pool" data-idx="${idx}">🩺 Тест пула</button>
          <label class="row-group" style="font-size:12px;">
            <input type="checkbox" class="p-proxy" data-idx="${idx}" ${p.useProxy ? 'checked' : ''} style="width:auto;" />
            Через CORS-прокси
          </label>
        </div>
        <details style="font-size:12px;">
          <summary style="cursor:pointer; color:var(--text-muted);">Дополнительно</summary>
          <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
            <div class="row-group">
              <span>Temp:</span><input type="number" step="0.05" min="0" max="2" class="p-temp" data-idx="${idx}" value="${p.temperature ?? 0.3}" style="width:70px;" />
              <span>MaxTokens:</span><input type="number" class="p-tokens" data-idx="${idx}" value="${p.maxTokens ?? 8192}" style="width:90px;" />
            </div>
            <label class="row-group">
              <input type="checkbox" class="p-autocont" data-idx="${idx}" ${p.autoContinue !== false ? 'checked' : ''} style="width:auto;" />
              Авто-докачка при обрыве
            </label>
            <input type="text" class="p-headers" data-idx="${idx}" value="${escapeHtml(p.customHeaders)}" placeholder='Custom Headers JSON' />
          </div>
        </details>
      </div>
    </div>
  `;
}

export function saveProvidersState(container) {
  const proxyInp = container.querySelector('#inpCorsProxy');
  if (proxyInp) Storage.state.corsProxy = proxyInp.value.trim();

  container.querySelectorAll('.p-title').forEach((el) => {
    const i = el.dataset.idx;
    const p = Storage.state.providers[i];
    if (!p) return;
    p.title = el.value.trim() || 'Провайдер';
    p.enabled = container.querySelector(`.p-enabled[data-idx="${i}"]`).checked;
    p.useProxy = !!container.querySelector(`.p-proxy[data-idx="${i}"]`)?.checked;
    p.baseUrl = container.querySelector(`.p-url[data-idx="${i}"]`).value.trim();
    p.model = container.querySelector(`.p-model-val[data-idx="${i}"]`).value.trim();
    p.apiKeys = container.querySelector(`.p-keys[data-idx="${i}"]`).value.split(/[\n,]+/).map((k) => k.trim()).filter(Boolean);
    p.temperature = parseFloat(container.querySelector(`.p-temp[data-idx="${i}"]`).value) || 0.3;
    p.maxTokens = parseInt(container.querySelector(`.p-tokens[data-idx="${i}"]`).value, 10) || 8192;
    p.autoContinue = container.querySelector(`.p-autocont[data-idx="${i}"]`).checked;
    p.customHeaders = container.querySelector(`.p-headers[data-idx="${i}"]`).value.trim();
  });
  Storage.save();
}

export function bindProvidersEvents(container, rerender) {
  container.querySelector('#btnAddEmptyProv').onclick = () => {
    saveProvidersState(container);
    Storage.state.providers.push({ id: 'prov_' + Date.now(), ...structuredClone(PROVIDER_PRESETS.empty) });
    Storage.save();
    rerender();
  };

  container.querySelector('#presetProvSelect').onchange = (e) => {
    if (!e.target.value) return;
    saveProvidersState(container);
    Storage.state.providers.push({ id: 'prov_' + Date.now(), ...structuredClone(PROVIDER_PRESETS[e.target.value]) });
    Storage.save();
    rerender();
  };

  container.querySelectorAll('.btn-p-dup').forEach((btn) => {
    btn.onclick = () => {
      saveProvidersState(container);
      const copy = structuredClone(Storage.state.providers[btn.dataset.idx]);
      copy.id = 'prov_' + Date.now();
      copy.title += ' (копия)';
      Storage.state.providers.push(copy);
      Storage.save();
      rerender();
    };
  });

  container.querySelectorAll('.btn-p-del').forEach((btn) => {
    btn.onclick = () => {
      saveProvidersState(container);
      Storage.state.providers.splice(btn.dataset.idx, 1);
      Storage.save();
      rerender();
    };
  });

  container.querySelectorAll('.btn-toggle-manual').forEach((btn) => {
    btn.onclick = () => {
      saveProvidersState(container);
      const p = Storage.state.providers[btn.dataset.idx];
      manualMode[p.id] = !manualMode[p.id];
      rerender();
    };
  });

  container.querySelectorAll('.btn-fetch-models').forEach((btn) => {
    btn.onclick = async () => {
      saveProvidersState(container);
      const p = Storage.state.providers[btn.dataset.idx];
      btn.textContent = '⏳...';
      try {
        const list = await fetchModelsList(p.id);
        cachedModels[p.id] = list;
        manualMode[p.id] = false;
        if (list.length && !list.includes(p.model)) p.model = list[0];
        Storage.save();
        rerender();
      } catch (e) {
        alert(e.message);
        btn.textContent = '🔄 Модели';
      }
    };
  });

  container.querySelectorAll('.btn-test-pool').forEach((btn) => {
    btn.onclick = async () => {
      saveProvidersState(container);
      btn.textContent = '⏳...';
      await pingProviderKeys(Storage.state.providers[btn.dataset.idx].id, rerender);
    };
  });
}
