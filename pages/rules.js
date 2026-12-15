// ==========================================
// ВКЛАДКА: ПРАВИЛА И ПРЕСЕТЫ
// ==========================================

import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project-fs.js';
import { escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { dialogPrompt, dialogConfirm } from '../components/dialog.js';
import { createButton, createIconButton } from '../components/button.js';
import { createCard } from '../components/card.js';

function refreshRulesTab() {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'settings-wrap';
  wrap.style.cssText = 'width:100%; max-width:760px; margin:0 auto; display:flex; flex-direction:column; gap:12px;';
  wrap.appendChild(renderRules());
  bindRules(wrap);
  body.appendChild(wrap);
}

function renderPresetsBar() {
  const bar = document.getElementById('presetsBar');
  if (!bar) return;
  bar.innerHTML = Storage.state.presets
    .map((p, i) => `<button data-preset="${i}">${escapeHtml(p.label)}</button>`)
    .join('');
}

export function renderRules() {
  const container = document.createElement('div');
  container.style.cssText = 'display:flex; flex-direction:column; gap:14px; width:100%;';

  const activeProf = ProjectFS.active().ruleProfile;
  const list = document.createElement('div');
  list.className = 'list';

  Object.keys(Storage.state.ruleProfiles).forEach(name => {
    const isActive = name === activeProf;
    const actions = [];

    if (!isActive) {
      actions.push(createIconButton({
        icon: 'check',
        title: 'Сделать активным',
        onClick: () => {
          ProjectFS.active().ruleProfile = name;
          Storage.save();
          toast(`Активный профиль: ${name}`, 'success');
          refreshRulesTab();
        }
      }));
    }

    actions.push(
      createIconButton({ icon: 'edit', title: 'Редактировать', onClick: () => openRulesModal(name) }),
      createIconButton({
        icon: 'trash',
        title: 'Удалить',
        onClick: async () => {
          if (Object.keys(Storage.state.ruleProfiles).length <= 1) {
            return toast('Нельзя удалить последний профиль', 'error');
          }
          if (!(await dialogConfirm(`Удалить профиль «${name}»?`, { danger: true, okText: 'Удалить' }))) return;
          delete Storage.state.ruleProfiles[name];
          if (ProjectFS.active().ruleProfile === name) {
            ProjectFS.active().ruleProfile = Object.keys(Storage.state.ruleProfiles)[0];
          }
          Storage.save();
          refreshRulesTab();
          toast('Профиль удален', 'success');
        }
      })
    );

    list.appendChild(createCard({
      title: name + (isActive ? ' (активен)' : ''),
      subtitle: `${Storage.state.ruleProfiles[name].length} правил`,
      active: isActive,
      actions
    }));
  });

  container.appendChild(list);

  const addBtn = createButton({
    text: '+ Добавить профиль правил',
    variant: 'primary',
    onClick: async () => {
      const name = await dialogPrompt('Название нового профиля правил:');
      if (name && name.trim()) {
        const clean = name.trim();
        if (Storage.state.ruleProfiles[clean]) {
          return toast('Профиль с таким именем уже существует', 'error');
        }
        Storage.state.ruleProfiles[clean] = [{ text: 'Выполняй задачу строго по ТЗ.', enabled: true }];
        Storage.save();
        refreshRulesTab();
        toast(`Профиль «${clean}» создан`, 'success');
      }
    }
  });
  addBtn.style.width = '100%';
  container.appendChild(addBtn);

  // Редактор быстрых пресетов
  const presets = Storage.state.presets || [];
  const presetsCard = document.createElement('div');
  presetsCard.className = 'card';
  presetsCard.innerHTML = `
    <div class="row-group" style="justify-content:space-between; ${presets.length ? 'margin-bottom:10px;' : ''}">
      <div>
        <div style="font-weight:600; font-size:14px;">Быстрые пресеты</div>
        <div class="card-sub">${presets.length ? 'Кнопки быстрого ввода над полем сообщения' : 'Нет добавленных пресетов'}</div>
      </div>
      <button type="button" class="btn btn-sm btn-primary" id="btnAddPreset">+ Пресет</button>
    </div>
    ${presets.length ? '<div class="list" id="presetsEditorList"></div>' : ''}
  `;

  const pList = presetsCard.querySelector('#presetsEditorList');
  if (pList) {
    presets.forEach((pr, idx) => {
      const item = document.createElement('div');
      item.className = 'list-item';
      item.innerHTML = `
        <div style="min-width:0; flex:1;">
          <div style="font-weight:600; font-size:13px;">${escapeHtml(pr.label)}</div>
          <div class="text-muted" style="font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(pr.text)}</div>
        </div>
        <button type="button" class="btn btn-sm btn-danger" data-del="${idx}">✕</button>
      `;
      item.querySelector('[data-del]').onclick = () => {
        Storage.state.presets.splice(idx, 1);
        Storage.save();
        renderPresetsBar();
        refreshRulesTab();
      };
      pList.appendChild(item);
    });
  }

  presetsCard.querySelector('#btnAddPreset').onclick = async () => {
    const label = await dialogPrompt('Короткое название кнопки (например: ⚡ Оптимизировать):');
    if (!label || !label.trim()) return;
    const text = await dialogPrompt('Текст запроса при нажатии:');
    if (!text || !text.trim()) return;
    Storage.state.presets.push({ label: label.trim(), text: text.trim() });
    Storage.save();
    renderPresetsBar();
    refreshRulesTab();
    toast('Пресет добавлен', 'success');
  };

  container.appendChild(presetsCard);
  return container;
}

export function bindRules(container) {}
function openRulesModal(profileName) {
  const rules = structuredClone(Storage.state.ruleProfiles[profileName] || []);
  const isActive = ProjectFS.active().ruleProfile === profileName;

  const overlay = document.createElement('div');
  overlay.className = 'modal open';
  overlay.dataset.dynamicModal = 'true';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <span>Профиль: ${escapeHtml(profileName)}</span>
        <button class="btn-icon" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Название профиля</label>
          <input type="text" class="input" id="editProfileName" value="${escapeHtml(profileName)}" ${isActive ? 'disabled' : ''} />
        </div>
        <div class="form-group">
          <label class="form-label">Правила проекта</label>
          <div id="rulesListContainer" class="list"></div>
          <button type="button" class="btn btn-sm" id="btnAddRuleInForm" style="margin-top:6px;">+ Добавить правило</button>
        </div>
        <details>
          <summary class="text-muted" style="cursor:pointer; font-size:12px;">Системные роли ИИ</summary>
          <div class="form-group" style="margin-top:8px;">
            <label class="form-label">Архитектор:</label>
            <textarea class="textarea" id="roleArch" rows="3">${escapeHtml(Storage.state.roles.architect)}</textarea>
            <label class="form-label">Разработчик:</label>
            <textarea class="textarea" id="roleDev" rows="3">${escapeHtml(Storage.state.roles.developer)}</textarea>
            <label class="form-label">Solo:</label>
            <textarea class="textarea" id="roleSolo" rows="3">${escapeHtml(Storage.state.roles.universal)}</textarea>
          </div>
        </details>
      </div>
      <div class="modal-footer">
        ${!isActive ? `<button type="button" class="btn" id="btnSetActive">Сделать активным</button>` : ''}
        <button type="button" class="btn" id="btnCancel">Отмена</button>
        <button type="button" class="btn btn-primary" id="btnSave">Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  const rulesContainer = overlay.querySelector('#rulesListContainer');

  const renderRulesList = () => {
    rulesContainer.innerHTML = rules.map((r, i) => `
      <div class="row-group" style="flex-wrap:nowrap; margin-bottom:4px;">
        <input type="checkbox" class="chk-rule" data-idx="${i}" ${r.enabled ? 'checked' : ''} style="width:auto;" />
        <input type="text" class="input inp-rule" data-idx="${i}" value="${escapeHtml(r.text)}" style="flex:1;" />
        <button type="button" class="btn btn-sm btn-danger btn-del-rule" data-idx="${i}">✕</button>
      </div>
    `).join('');

    rulesContainer.querySelectorAll('.btn-del-rule').forEach(btn => {
      btn.onclick = () => {
        rules.splice(Number(btn.dataset.idx), 1);
        renderRulesList();
      };
    });
  };
  renderRulesList();

  overlay.querySelector('#btnAddRuleInForm').onclick = () => {
    rules.push({ text: 'Новое правило...', enabled: true });
    renderRulesList();
  };

  overlay.querySelector('#btnCloseModal').onclick = close;
  overlay.querySelector('#btnCancel').onclick = close;

  const setActiveBtn = overlay.querySelector('#btnSetActive');
  if (setActiveBtn) {
    setActiveBtn.onclick = () => {
      ProjectFS.active().ruleProfile = profileName;
      Storage.save();
      toast(`Активный профиль: ${profileName}`, 'success');
      close();
      refreshRulesTab();
    };
  }

  overlay.querySelector('#btnSave').onclick = () => {
    const newName = overlay.querySelector('#editProfileName').value.trim();
    if (!newName) return toast('Название не может быть пустым', 'error');

    const updated = [];
    rulesContainer.querySelectorAll('.inp-rule').forEach(inp => {
      const i = inp.dataset.idx;
      const chk = rulesContainer.querySelector(`.chk-rule[data-idx="${i}"]`);
      if (inp.value.trim()) updated.push({ text: inp.value.trim(), enabled: chk.checked });
    });

    if (newName !== profileName && !isActive) {
      Storage.state.ruleProfiles[newName] = updated;
      delete Storage.state.ruleProfiles[profileName];
    } else {
      Storage.state.ruleProfiles[profileName] = updated;
    }

    Storage.state.roles.architect = overlay.querySelector('#roleArch').value;
    Storage.state.roles.developer = overlay.querySelector('#roleDev').value;
    Storage.state.roles.universal = overlay.querySelector('#roleSolo').value;

    Storage.save();
    toast('Профиль сохранен', 'success');
    close();
    refreshRulesTab();
  };
}
