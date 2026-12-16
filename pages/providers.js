// ==========================================
// ВКЛАДКА: ПРОВАЙДЕРЫ И ИХ ВОЗМОЖНОСТИ
// ==========================================

import { Storage } from '../core/storage.js';
import { PROVIDER_PRESETS } from '../core/presets.js';
import { CAPABILITY_DEFS } from '../core/capabilities.js';
import { KeyRotator } from '../services/key-rotator.js';
import { fetchModelsList, pingProviderKeys } from '../services/model-loader.js';
import { escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { createCard } from '../components/card.js';
import { createButton, createIconButton } from '../components/button.js';
import { dialogConfirm } from '../components/dialog.js';

function refreshProvidersTab() {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'settings-wrap';
  wrap.style.cssText = 'width:100%; max-width:760px; margin:0 auto; display:flex; flex-direction:column; gap:12px;';
  wrap.appendChild(renderProviders());
  bindProviders(wrap);
  body.appendChild(wrap);
  if (window.__updateTopSelectors) window.__updateTopSelectors();
  if (window.__syncCapabilitiesUI) window.__syncCapabilitiesUI();
}

export function renderProviders() {
  const container = document.createElement('div');
  container.style.cssText = 'display:flex; flex-direction:column; gap:14px; width:100%;';

  const proxyCard = document.createElement('div');
  proxyCard.className = 'card';
  proxyCard.innerHTML = `
    <div class="form-group">
      <label class="form-label">CORS-прокси (Cloudflare Worker)</label>
      <div class="row-group" style="flex-wrap:nowrap;">
        <input type="text" class="input" id="corsProxyInput" value="${escapeHtml(Storage.state.corsProxy || '')}" placeholder="https://workers.dev" style="flex:1;" />
        <button class="btn btn-primary" id="btnSaveProxy">Сохранить</button>
      </div>
      <div class="form-hint">Необходим для Z.ai и API, блокирующих прямые браузерные запросы</div>
    </div>
  `;
  proxyCard.querySelector('#btnSaveProxy').onclick = () => {
    Storage.state.corsProxy = proxyCard.querySelector('#corsProxyInput').value.trim();
    Storage.save();
    toast('CORS-прокси сохранён', 'success');
  };
  container.appendChild(proxyCard);

  const list = document.createElement('div');
  list.className = 'list';
  list.id = 'providersList';

  Storage.state.providers.forEach((p) => {
    list.appendChild(renderProviderItem(p));
  });
  container.appendChild(list);

  const addBtn = createButton({
    text: '+ Добавить провайдера',
    variant: 'primary',
    onClick: () => openProviderModal(null)
  });
  addBtn.style.width = '100%';
  container.appendChild(addBtn);

  return container;
}

function renderProviderItem(p) {
  const dots = (p.apiKeys || new Array()).map((_, k) => `<span class="dot dot-${KeyRotator.status(p.id, k)}"></span>`).join(' ');
  const modelCount = Storage.state.models.filter(m => m.providerId === p.id).length;
  const capBadges = Object.entries(p.capabilities || {})
    .filter(([k, val]) => val && CAPABILITY_DEFS[k])
    .map(([k]) => `${CAPABILITY_DEFS[k].icon}`)
    .join(' ');

  const actions = new Array(
    createIconButton({
      icon: 'refresh',
      title: 'Проверить API-ключи',
      onClick: async () => {
        if (!p.apiKeys?.length) return toast('Нет добавленных ключей', 'error');
        toast(`Проверка ключей (${p.title})...`);
        await pingProviderKeys(p.id, () => refreshProvidersTab());
        toast('Проверка ключей завершена', 'success');
      }
    }),
    createIconButton({
      icon: 'edit',
      title: 'Редактировать',
      onClick: () => openProviderModal(p)
    }),
    createIconButton({
      icon: 'trash',
      title: 'Удалить',
      onClick: async () => {
        if (!(await dialogConfirm(`Удалить провайдера «${p.title}»?`, { danger: true, okText: 'Удалить' }))) return;
        Storage.state.providers = Storage.state.providers.filter(x => x.id !== p.id);
        Storage.state.models = Storage.state.models.filter(m => m.providerId !== p.id);
        Storage.save();
        toast('Провайдер удален', 'success');
        refreshProvidersTab();
      }
    })
  );

  return createCard({
    title: `${p.title}${p.enabled === false ? ' (отключен)' : ''} ${capBadges}`,
    subtitle: `${p.apiKeys?.length || 0} ключей · ${modelCount} моделей ${dots}`,
    actions
  });
}

export function bindProviders(container) {}
function openProviderModal(provider) {
  const isNew = !provider;
  const p = provider ? structuredClone(provider) : {
    id: 'prov_' + Date.now(),
    ...structuredClone(PROVIDER_PRESETS.empty)
  };
  if (!p.capabilities) p.capabilities = structuredClone(PROVIDER_PRESETS.empty.capabilities);

  let fetchedPool = Storage.state.models
    .filter(m => m.providerId === p.id)
    .map(m => m.name);
  let selectedSet = new Set(fetchedPool);
  let modelFilter = '';

  const presetButtons = `
    <div class="form-group">
      <label class="form-label">Быстрый выбор пресета (заполнит правильный Base URL)</label>
      <div class="row-group" id="presetChips">
        ${Object.entries(PROVIDER_PRESETS).filter(([k]) => k !== 'empty').map(([key, pr]) =>
          `<button type="button" class="btn btn-sm" data-preset="${key}">${escapeHtml(pr.title)}</button>`
        ).join('')}
      </div>
    </div>
  `;

  const capCheckboxes = Object.values(CAPABILITY_DEFS).map(c => `
    <label class="list-item" style="cursor:pointer; padding:8px 12px;">
      <div>
        <div style="font-size:13px; font-weight:500;">${c.icon} ${escapeHtml(c.label)}</div>
        <div class="text-muted" style="font-size:11px;">${escapeHtml(c.description)}</div>
      </div>
      <input type="checkbox" class="chk-cap" data-cap="${c.id}" ${p.capabilities[c.id] ? 'checked' : ''} style="width:auto;" />
    </label>
  `).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal open';
  overlay.dataset.dynamicModal = 'true';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <span>${isNew ? 'Подключить ИИ-провайдера' : 'Настройка провайдера'}</span>
        <button class="btn-icon" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        ${presetButtons}
        <div class="form-group">
          <label class="form-label">Название</label>
          <input type="text" class="input" id="editTitle" value="${escapeHtml(p.title)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Base URL</label>
          <input type="text" class="input" id="editBaseUrl" value="${escapeHtml(p.baseUrl)}" placeholder="https://example.com" />
        </div>
        <div class="form-group">
          <label class="form-label">API-ключи (каждый с новой строки или через запятую)</label>
          <textarea class="textarea" id="editApiKeys" rows="3" placeholder="sk-...">${escapeHtml((p.apiKeys || new Array()).join('\n'))}</textarea>
        </div>
        <div class="row-group">
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="editEnabled" ${p.enabled !== false ? 'checked' : ''} style="width:auto;" /> Включен</label>
          <label class="row-group" style="cursor:pointer;"><input type="checkbox" id="editUseProxy" ${p.useProxy ? 'checked' : ''} style="width:auto;" /> Через CORS-прокси</label>
        </div>

        <details>
          <summary class="form-label" style="cursor:pointer; padding:4px 0;">✨ Возможности провайдера (передаются в общий интерфейс Prism)</summary>
          <div class="list" style="margin-top:8px;">${capCheckboxes}</div>
        </details>

        <div class="form-group">
          <div class="row-group" style="justify-content:space-between;">
            <label class="form-label" style="margin:0;">Активные модели (${selectedSet.size})</label>
            <div class="row-group">
              <button type="button" class="btn btn-sm btn-primary" id="btnFetchModels">🔄 Загрузить с API</button>
              <button type="button" class="btn btn-sm btn-danger" id="btnClearModels">Очистить</button>
            </div>
          </div>
          <div class="row-group" style="flex-wrap:nowrap; margin-top:6px;">
            <input type="text" class="input" id="inpManualModel" placeholder="Добавить модель вручную (напр. glm-4.7)" style="flex:1;" />
            <button type="button" class="btn btn-sm" id="btnAddManualModel">+ Добавить</button>
          </div>
          <input type="search" class="input" id="inpModelSearch" placeholder="Фильтр по списку моделей..." style="margin-top:6px;" />
          <div id="modelsContainer" class="list" style="margin-top:6px; max-height:190px; overflow-y:auto;"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="btnCancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="btnSave">Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#btnCloseModal').onclick = close;
  overlay.querySelector('#btnCancel').onclick = close;

  const chips = overlay.querySelector('#presetChips');
  if (chips) {
    chips.onclick = (e) => {
      const key = e.target.dataset?.preset;
      if (!key || !PROVIDER_PRESETS[key]) return;
      const pr = PROVIDER_PRESETS[key];
      overlay.querySelector('#editTitle').value = pr.title;
      overlay.querySelector('#editBaseUrl').value = pr.baseUrl;
      overlay.querySelector('#editUseProxy').checked = !!pr.useProxy;
      overlay.querySelectorAll('.chk-cap').forEach(chk => {
        chk.checked = !!pr.capabilities?.[chk.dataset.cap];
      });
      toast(`Применён шаблон: ${pr.title}`);
    };
  }

  const modelsContainer = overlay.querySelector('#modelsContainer');
  const labelCounter = overlay.querySelector('label[style*="margin:0"]');

  const renderModels = () => {
    if (labelCounter) labelCounter.textContent = `Активные модели (${selectedSet.size})`;
    const q = modelFilter.trim().toLowerCase();
    const visible = fetchedPool.filter(name => !q || name.toLowerCase().includes(q));

    if (!visible.length) {
      modelsContainer.innerHTML = `<p class="text-muted" style="font-size:12px; padding:8px;">${fetchedPool.length ? 'Ничего не найдено' : 'Загрузите модели с API или впишите название вручную выше'}</p>`;
      return;
    }

    modelsContainer.innerHTML = visible.map(name => `
      <label class="list-item" style="cursor:pointer; padding:8px 12px;">
        <span style="font-size:13px; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(name)}</span>
        <input type="checkbox" class="chk-mod" data-name="${escapeHtml(name)}" ${selectedSet.has(name) ? 'checked' : ''} style="width:auto;" />
      </label>
    `).join('');

    modelsContainer.querySelectorAll('.chk-mod').forEach(chk => {
      chk.onchange = () => {
        if (chk.checked) selectedSet.add(chk.dataset.name);
        else selectedSet.delete(chk.dataset.name);
        if (labelCounter) labelCounter.textContent = `Активные модели (${selectedSet.size})`;
      };
    });
  };
  renderModels();

  const manualInp = overlay.querySelector('#inpManualModel');
  overlay.querySelector('#btnAddManualModel').onclick = () => {
    const name = manualInp.value.trim();
    if (!name) return;
    if (!fetchedPool.includes(name)) fetchedPool.unshift(name);
    selectedSet.add(name);
    manualInp.value = '';
    renderModels();
    toast(`Модель «${name}» добавлена`, 'success');
  };

  overlay.querySelector('#inpModelSearch').oninput = (e) => {
    modelFilter = e.target.value;
    renderModels();
  };

  overlay.querySelector('#btnClearModels').onclick = () => {
    fetchedPool = new Array();
    selectedSet.clear();
    renderModels();
  };

  overlay.querySelector('#btnFetchModels').onclick = async () => {
    const btn = overlay.querySelector('#btnFetchModels');
    btn.disabled = true;
    btn.textContent = '⏳ Загрузка...';
    try {
      let baseUrl = overlay.querySelector('#editBaseUrl').value.trim();
      if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = 'https://' + baseUrl;
      const apiKeys = overlay.querySelector('#editApiKeys').value.split(/[\n,]+/).map(k => k.trim()).filter(Boolean);
      const useProxy = overlay.querySelector('#editUseProxy').checked;
      if (!apiKeys.length) throw new Error('Добавьте хотя бы один API-ключ.');

      const tempProv = { ...p, baseUrl, apiKeys, useProxy };
      const idx = Storage.state.providers.findIndex(x => x.id === p.id);
      const prevProv = idx >= 0 ? Storage.state.providers.at(idx) : null;
      if (idx >= 0) Storage.state.providers.splice(idx, 1, tempProv);
      else Storage.state.providers.push(tempProv);

      try {
        const list = await fetchModelsList(p.id);
        fetchedPool = Array.from(new Set([...fetchedPool, ...list])).sort();
        if (selectedSet.size === 0 && list.length <= 15) {
          list.forEach(m => selectedSet.add(m));
        }
        toast(`Загружено моделей: ${list.length}. Отметьте нужные галочками.`, 'success');
        renderModels();
      } finally {
        if (idx >= 0) Storage.state.providers.splice(idx, 1, prevProv);
        else Storage.state.providers = Storage.state.providers.filter(x => x.id !== p.id);
      }
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Загрузить с API';
    }
  };

  overlay.querySelector('#btnSave').onclick = () => {
    const title = overlay.querySelector('#editTitle').value.trim() || 'Без названия';
    let baseUrl = overlay.querySelector('#editBaseUrl').value.trim();
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = 'https://' + baseUrl;
    const apiKeys = overlay.querySelector('#editApiKeys').value.split(/[\n,]+/).map(k => k.trim()).filter(Boolean);
    const enabled = overlay.querySelector('#editEnabled').checked;
    const useProxy = overlay.querySelector('#editUseProxy').checked;

    const capabilities = {};
    overlay.querySelectorAll('.chk-cap').forEach(chk => {
      capabilities[chk.dataset.cap] = chk.checked;
    });

    const existing = Storage.state.providers.find(x => x.id === p.id);
    if (!existing) {
      Storage.state.providers.push({ id: p.id, title, baseUrl, apiKeys, enabled, useProxy, capabilities, customHeaders: '' });
    } else {
      Object.assign(existing, { title, baseUrl, apiKeys, enabled, useProxy, capabilities });
    }

    Storage.state.models = Storage.state.models.filter(m => m.providerId !== p.id);
    Array.from(selectedSet).forEach((modelName, idx) => {
      Storage.state.models.push({
        id: `model_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        name: modelName,
        providerId: p.id
      });
    });

    Storage.save();
    toast('Провайдер и модели сохранены', 'success');
    close();
    refreshProvidersTab();
  };
}
