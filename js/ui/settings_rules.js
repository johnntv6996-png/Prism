import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';
import { escapeHtml } from './dom.js';

export function renderRulesAccordion() {
  const activeProf = ProjectFS.active().ruleProfile;
  const rules = Storage.state.ruleProfiles[activeProf] || [];

  return `
    <details class="acc-block">
      <summary class="acc-head">2. Профиль правил проекта (${escapeHtml(activeProf)})</summary>
      <div class="acc-body">
        <div class="row-group">
          <select id="selRuleProfile" style="flex:1;">
            ${Object.keys(Storage.state.ruleProfiles).map((p) => `<option value="${escapeHtml(p)}" ${p === activeProf ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('')}
          </select>
          <button class="small" id="btnNewProfile">+ Профиль</button>
          <button class="small danger" id="btnDelProfile">Удалить</button>
        </div>

        <div id="rulesList" style="display:flex; flex-direction:column; gap:6px; margin-top:8px;">
          ${rules.map((r, i) => `
            <div class="row-group" style="align-items:center;">
              <input type="checkbox" class="chk-rule" data-idx="${i}" ${r.enabled ? 'checked' : ''} style="width:auto;" />
              <input type="text" class="inp-rule" data-idx="${i}" value="${escapeHtml(r.text)}" style="flex:1;" />
              <button class="small danger btn-del-rule" data-idx="${i}">✕</button>
            </div>
          `).join('')}
        </div>
        <button class="small" id="btnAddRule" style="margin-top:6px;">+ Добавить правило</button>

        <details style="margin-top:10px; border-top:1px solid var(--border); padding-top:8px;">
          <summary style="cursor:pointer; color:var(--text-muted); font-size:12px;">Системные роли (Архитектор / Разработчик / Solo)</summary>
          <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
            <label style="font-size:12px;">Роль Архитектора:</label>
            <textarea id="roleArch" rows="2">${escapeHtml(Storage.state.roles.architect)}</textarea>
            <label style="font-size:12px;">Роль Разработчика:</label>
            <textarea id="roleDev" rows="2">${escapeHtml(Storage.state.roles.developer)}</textarea>
            <label style="font-size:12px;">Роль Solo:</label>
            <textarea id="roleSolo" rows="2">${escapeHtml(Storage.state.roles.universal)}</textarea>
          </div>
        </details>
      </div>
    </details>
  `;
}

export function saveRulesState(container) {
  const prof = ProjectFS.active().ruleProfile;
  const updated = [];
  container.querySelectorAll('.inp-rule').forEach((inp) => {
    const i = inp.dataset.idx;
    const chk = container.querySelector(`.chk-rule[data-idx="${i}"]`);
    if (inp.value.trim()) updated.push({ text: inp.value.trim(), enabled: chk.checked });
  });
  Storage.state.ruleProfiles[prof] = updated;
  Storage.state.roles.architect = container.querySelector('#roleArch').value;
  Storage.state.roles.developer = container.querySelector('#roleDev').value;
  Storage.state.roles.universal = container.querySelector('#roleSolo').value;
  Storage.save();
}

export function bindRulesEvents(container, rerender) {
  container.querySelector('#selRuleProfile').onchange = (e) => {
    saveRulesState(container);
    ProjectFS.active().ruleProfile = e.target.value;
    Storage.save();
    rerender();
  };

  container.querySelector('#btnNewProfile').onclick = () => {
    const name = prompt('Название нового профиля правил:');
    if (name && name.trim()) {
      saveRulesState(container);
      Storage.state.ruleProfiles[name.trim()] = [{ text: 'Выполняй задачу строго по ТЗ.', enabled: true }];
      ProjectFS.active().ruleProfile = name.trim();
      Storage.save();
      rerender();
    }
  };

  container.querySelector('#btnDelProfile').onclick = () => {
    const prof = ProjectFS.active().ruleProfile;
    if (Object.keys(Storage.state.ruleProfiles).length <= 1) return alert('Нельзя удалить последний профиль.');
    delete Storage.state.ruleProfiles[prof];
    ProjectFS.active().ruleProfile = Object.keys(Storage.state.ruleProfiles)[0];
    Storage.save();
    rerender();
  };

  container.querySelector('#btnAddRule').onclick = () => {
    saveRulesState(container);
    const prof = ProjectFS.active().ruleProfile;
    Storage.state.ruleProfiles[prof].push({ text: 'Новое правило...', enabled: true });
    Storage.save();
    rerender();
  };

  container.querySelectorAll('.btn-del-rule').forEach((btn) => {
    btn.onclick = () => {
      saveRulesState(container);
      const prof = ProjectFS.active().ruleProfile;
      Storage.state.ruleProfiles[prof].splice(btn.dataset.idx, 1);
      Storage.save();
      rerender();
    };
  });
}
