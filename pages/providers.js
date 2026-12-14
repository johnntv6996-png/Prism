// ==========================================
// ВКЛАДКА: ПРОВАЙДЕРЫ
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { KeyRotator } from '/Prism/services/key-rotator.js';
import { fetchModelsList } from '/Prism/services/model-loader.js';
import { escapeHtml } from '/Prism/tools/dom.js';
import { toast } from '/Prism/tools/toast.js';
import { createCard } from '/Prism/components/card.js';
import { createButton, createIconButton } from '/Prism/components/button.js';
import { createInput } from '/Prism/components/input.js';
import { dialogConfirm } from '/Prism/components/dialog.js';

export function renderProviders() {
  const container = document.createElement('div');
  container.className = 'providers-container';

  // CORS-прокси с кнопкой сохранения
  const proxyWrap = document.createElement('div');
  proxyWrap.className = 'form-group';

  const proxyLabel = document.createElement('label');
  proxyLabel.className = 'form-label';
  proxyLabel.textContent = 'CORS-прокси (Cloudflare Worker)';

  const proxyRow = document.createElement('div');
  proxyRow.style.display = 'flex';
  proxyRow.style.gap = '8px';
  proxyRow.style.alignItems = 'center';

  const proxyInput = createInput({
    value: Storage.state.corsProxy || '',
    placeholder: 'https://your-worker.workers.dev/?url='
  });
  proxyInput.id = 'corsProxyInput';
  proxyInput.style.flex = '1';

  const proxySaveBtn = createButton({
    text: 'Сохранить',
    variant: 'primary',
    size: 'sm',
    onClick: () => {
      Storage.state.corsProxy = proxyInput.value.trim();
      Storage.save();
      toast('CORS-прокси сохранён', 'success');
    }
  });

  proxyRow.appendChild(proxyInput);
  proxyRow.appendChild(proxySaveBtn);

  const proxyHint = document.createElement('div');
  proxyHint.className = 'form-hint';
  proxyHint.textContent = 'Нужен для Z.ai и других API, которые блокируют запросы из браузера';

  proxyWrap.appendChild(proxyLabel);
  proxyWrap.appendChild(proxyRow);
  proxyWrap.appendChild(proxyHint);
  container.appendChild(proxyWrap);

  // Список провайдеров
  const list = document.createElement('div');
  list.className = 'list';
  list.id = 'providersList';

  Storage.state.providers.forEach((p) => {
    list.appendChild(renderProviderItem(p));
  });
  container.appendChild(list);

  // Кнопка «Добавить провайдера»
  const addBtn = createButton({
    text: '+ Добавить провайдера',
    variant: 'primary',
    onClick: () => openProviderModal(null)
  });
  addBtn.style.marginTop = '12px';
  addBtn.style.width = '100%';
  container.appendChild(addBtn);

  return container;
}

function renderProviderItem(p) {
  const dots = (p.apiKeys || []).map((_, k) => `<span class="dot dot-${KeyRotator.status(p.id, k)}"></span>`).join(' ');
  const modelCount = Storage.state.models.filter(m => m.providerId === p.id).length;

  const actions = [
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
        const body = document.getElementById('settingsModalBody');
        body.innerHTML = '';
        body.appendChild(renderProviders());
        bindProviders(body);
      }
    })
  ];

  return createCard({
    title: p.title,
    subtitle: `${p.apiKeys?.length || 0} ключей · ${modelCount} моделей ${dots}`,
    actions
  });
}

export function bindProviders(container) {
  // Всё уже привязано при создании
}

function openProviderModal(provider) {
  const isNew = !provider;
  const p = provider || {
    title: 'Новый провайдер',
    baseUrl: '',
    apiKeys: [],
    enabled: true,
    useProxy: false,
    customHeaders: ''
  };

  const overlay = document.createElement('div');
  overlay.className = 'modal open';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <span>${isNew ? 'Новый провайдер' : 'Редактировать'}</span>
        <button class="btn-icon" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Название</label>
          <input type="text" class="input" id="editTitle" value="${escapeHtml(p.title)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Base URL</label>
          <input type="text" class="input" id="editBaseUrl" value="${escapeHtml(p.baseUrl)}" />
        </div>
        <div class="form-group">
          <label class="form-label">API-ключи (через запятую или с новой строки)</label>
          <textarea class="textarea" id="editApiKeys" rows="4">${escapeHtml((p.apiKeys || []).join('\n'))}</textarea>
        </div>
        <div class="flex gap-8">
          <label class="flex gap-4"><input type="checkbox" id="editEnabled" ${p.enabled !== false ? 'checked' : ''} /> Включен</label>
          <label class="flex gap-4"><input type="checkbox" id="editUseProxy" ${p.useProxy ? 'checked' : ''} /> Через прокси</label>
        </div>
        <div class="form-group">
          <label class="form-label">Модели</label>
          <button class="btn btn-sm" id="btnFetchModels">🔄 Загрузить модели</button>
          <div id="modelsContainer" class="list" style="margin-top:8px;"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn" id="btnCancel">Отмена</button>
        <button class="btn btn-primary" id="btnSave">Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();

  document.getElementById('btnCloseModal').onclick = close;
  document.getElementById('btnCancel').onclick = close;

  const modelsContainer = document.getElementById('modelsContainer');
  const renderModels = () => {
    const list = Storage.state.models.filter(m => m.providerId === p.id);
    modelsContainer.innerHTML = list.length
      ? list.map(m => `<div class="list-item"><span>${escapeHtml(m.name)}</span><button class="btn btn-sm btn-danger" data-id="${m.id}">✕</button></div>`).join('')
      : '<p class="text-muted">Нет моделей</p>';
    modelsContainer.querySelectorAll('[data-id]').forEach(btn => {
      btn.onclick = () => {
        Storage.state.models = Storage.state.models.filter(m => m.id !== btn.dataset.id);
        Storage.save();
        renderModels();
      };
    });
  };
  renderModels();

  document.getElementById('btnFetchModels').onclick = async () => {
    const btn = document.getElementById('btnFetchModels');
    btn.textContent = '⏳...';
    try {
      const baseUrl = document.getElementById('editBaseUrl').value.trim();
      const apiKeys = document.getElementById('editApiKeys').value.split(/[\n,]+/).map(k => k.trim()).filter(Boolean);
      if (!apiKeys.length) throw new Error('Добавьте хотя бы один API-ключ.');

      const tempProv = { ...p, baseUrl, apiKeys, id: p.id || 'temp' };
      const oldProvs = [...Storage.state.providers];
      Storage.state.providers.push(tempProv);

      const list = await fetchModelsList(tempProv.id);
      Storage.state.providers = oldProvs;

      list.forEach(modelName => {
        const exists = Storage.state.models.find(m => m.providerId === p.id && m.name === modelName);
        if (!exists && p.id) {
          Storage.state.models.push({ id: 'model_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name: modelName, providerId: p.id });
        }
      });
      Storage.save();
      toast(`Загружено моделей: ${list.length}`, 'success');
      renderModels();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.textContent = '🔄 Загрузить модели';
    }
  };

  document.getElementById('btnSave').onclick = () => {
    const title = document.getElementById('editTitle').value.trim() || 'Без названия';
    let baseUrl = document.getElementById('editBaseUrl').value.trim();
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = 'https://' + baseUrl;
    const apiKeys = document.getElementById('editApiKeys').value.split(/[\n,]+/).map(k => k.trim()).filter(Boolean);
    const enabled = document.getElementById('editEnabled').checked;
    const useProxy = document.getElementById('editUseProxy').checked;

    if (isNew) {
      const newProv = { id: 'prov_' + Date.now(), title, baseUrl, apiKeys, enabled, useProxy, customHeaders: '' };
      Storage.state.providers.push(newProv);
      p.id = newProv.id;
    } else {
      Object.assign(p, { title, baseUrl, apiKeys, enabled, useProxy });
    }
    Storage.save();
    toast('Сохранено', 'success');
    close();

    const body = document.getElementById('settingsModalBody');
    body.innerHTML = '';
    body.appendChild(renderProviders());
    bindProviders(body);
  };
}