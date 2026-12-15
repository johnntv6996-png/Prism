// ==========================================
// ВКЛАДКА: ПРАВИЛА
// ==========================================

import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project-fs.js';
import { escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { dialogPrompt, dialogConfirm } from '../components/dialog.js';
import { createButton, createIconButton } from '../components/button.js';
import { createCard } from '../components/card.js';

export function renderRules() {
  const container = document.createElement('div');
  container.className = 'rules-container';

  const activeProf = ProjectFS.active().ruleProfile;
  const list = document.createElement('div');
  list.className = 'list';
  list.id = 'rulesList';

  Object.keys(Storage.state.ruleProfiles).forEach(name => {
    const isActive = name === activeProf;
    const actions = [
      createIconButton({ icon: 'edit', title: 'Редактировать', onClick: () => openRulesModal(name) }),
      createIconButton({
        icon: 'trash',
        title: 'Удалить',
        onClick: async () => {
          if (Object.keys(Storage.state.ruleProfiles).length <= 1) {
            toast('Нельзя удалить последний профиль', 'error');
            return;
          }
          if (!(await dialogConfirm(`Удалить профиль «${name}»?`, { danger: true, okText: 'Удалить' }))) return;
          delete Storage.state.ruleProfiles[name];
          if (ProjectFS.active().ruleProfile === name) {
            ProjectFS.active().ruleProfile = Object.keys(Storage.state.ruleProfiles)[0];
          }
          Storage.save();
          refreshList(container);
          toast('Профиль удален', 'success');
        }
      })
    ];

    list.appendChild(createCard({
      title: name + (isActive ? ' (активен)' : ''),
      subtitle: `${Storage.state.ruleProfiles[name].length} правил`,
      active: isActive,
      actions
    }));
  });

  container.appendChild(list);

  const addBtn = createButton({
    text: '+ Добавить профиль',
    variant: 'primary',
    onClick: async () => {
      const name = await dialogPrompt('Название нового профиля правил:');
      if (name && name.trim()) {
        const clean = name.trim();
        if (Storage.state.ruleProfiles[clean]) {
          toast('Профиль с таким именем уже существует', 'error');
          return;
        }
        Storage.state.ruleProfiles[clean] = [{ text: 'Выполняй задачу строго по ТЗ.', enabled: true }];
        Storage.save();
        refreshList(container);
        toast(`Профиль «${clean}» создан`, 'success');
      }
    }
  });
  addBtn.style.marginTop = '12px';
  addBtn.style.width = '100%';
  container.appendChild(addBtn);

  return container;
}

function refreshList(container) {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(renderRules());
  bindRules(body);
}

export function bindRules(container) {}

function openRulesModal(profileName) {
  const rules = Storage.state.ruleProfiles[profileName] || [];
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
          <button class="btn btn-sm" id="btnAddRuleInForm" style="margin-top:6px;">+ Добавить правило</button>
        </div>
        <details>
          <summary class="text-muted" style="cursor:pointer;font-size:12px;">Системные роли</summary>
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
        ${!isActive ? `<button class="btn" id="btnSetActive">Сделать активным</button>` : ''}
        <button class="btn" id="btnCancel">Отмена</button>
        <button class="btn btn-primary" id="btnSave">Сохранить</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  const rulesContainer = overlay.querySelector('#rulesListContainer');

  const renderRulesList = () => {
    rulesContainer.innerHTML = rules.map((r, i) => `
      <div class="flex gap-4" style="align-items:center;margin-bottom:4px;">
        <input type="checkbox" class="chk-rule" data-idx="${i}" ${r.enabled ? 'checked' : ''} />
        <input type="text" class="input inp-rule" data-idx="${i}" value="${escapeHtml(r.text)}" style="flex:1;" />
        <button class="btn btn-sm btn-danger btn-del-rule" data-idx="${i}">✕</button>
      </div>
    `).join('');
  };
  renderRulesList();

  const bindRulesList = () => {
    rulesContainer.querySelectorAll('.btn-del-rule').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.idx);
        rules.splice(idx, 1);
        renderRulesList();
        bindRulesList();
      };
    });
  };
  bindRulesList();

  overlay.querySelector('#btnAddRuleInForm').onclick = () => {
    rules.push({ text: 'Новое правило...', enabled: true });
    renderRulesList();
    bindRulesList();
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
      refreshList();
    };
  }

  overlay.querySelector('#btnSave').onclick = () => {
    const newName = overlay.querySelector('#editProfileName').value.trim();
    if (!newName) { toast('Название не может быть пустым', 'error'); return; }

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
    refreshList();
  };
}
