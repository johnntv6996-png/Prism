// ==========================================
// ВКЛАДКА: GITHUB
// ==========================================

import { Storage } from '../core/storage.js';
import { getUserRepos, getRepoBranches } from '../services/github-core.js';
import { pullRepoTree, pushWorkspaceAtomically } from '../services/github-sync.js';
import { getBranchCommits, rollbackBranchTo } from '../services/github-history.js';
import { escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { dialogPrompt, dialogConfirm } from '../components/dialog.js';
import { createCard } from '../components/card.js';
import { createIconButton } from '../components/button.js';

let ghCommits = new Array();

function refreshGithubTab() {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'settings-wrap';
  wrap.style.cssText = 'width:100%; max-width:760px; margin:0 auto; display:flex; flex-direction:column; gap:12px;';
  wrap.appendChild(renderGithub());
  bindGithub(wrap);
  body.appendChild(wrap);
}

export function renderGithub() {
  const container = document.createElement('div');
  container.style.cssText = 'display:flex; flex-direction:column; gap:12px; width:100%;';

  const gh = Storage.state.github;
  const isConnected = !!gh.token;

  container.appendChild(createCard({
    title: 'Подключение к GitHub',
    subtitle: isConnected ? 'Personal Access Token установлен' : 'Токен не задан — нажмите редактировать',
    actions: [
      createIconButton({ icon: 'edit', title: 'Настроить', onClick: () => openGithubModal() })
    ]
  }));

  if (isConnected) {
    container.appendChild(createCard({
      title: `Репозиторий: ${escapeHtml(gh.repo || 'не выбран')}`,
      subtitle: `Ветка: ${escapeHtml(gh.branch || 'main')} · Папка: ${escapeHtml(gh.rootPath || 'корень')}${gh.autoPush ? ' · Авто-пуш ВКЛ' : ''}`,
      actions: [
        createIconButton({ icon: 'settings', title: 'Сменить репозиторий', onClick: () => openGithubModal() })
      ]
    }));

    const actionsCard = document.createElement('div');
    actionsCard.className = 'card';
    actionsCard.innerHTML = `
      <div class="row-group">
        <button class="btn btn-primary" id="btnGhPull">📥 Pull в проект</button>
        <button class="btn btn-success" id="btnGhPush">☁️ Push из workspace</button>
        <button class="btn" id="btnGhHistory">🕒 История коммитов</button>
      </div>
    `;
    container.appendChild(actionsCard);

    if (ghCommits.length) {
      const commitsList = document.createElement('div');
      commitsList.className = 'list';
      commitsList.innerHTML = '<div class="form-label" style="margin-top:6px;">Последние коммиты</div>' +
        ghCommits.map(c => `
          <div class="card">
            <div class="row-group" style="justify-content:space-between; margin-bottom:6px;">
              <b style="font-size:13px;">[${c.shortSha}] ${escapeHtml(c.message)}</b>
              <span class="text-muted" style="font-size:11px;">${c.date}</span>
            </div>
            <div class="row-group">
              <button class="btn btn-sm btn-gh-checkout" data-sha="${c.sha}">📥 Взять в проект</button>
              <button class="btn btn-sm btn-danger btn-gh-rollback" data-sha="${c.sha}">⏪ Откатить ветку</button>
            </div>
          </div>
        `).join('');
      container.appendChild(commitsList);
    }
  }

  return container;
}

export function bindGithub(container) {
  const pullBtn = container.querySelector('#btnGhPull');
  if (pullBtn) {
    pullBtn.onclick = async () => {
      pullBtn.disabled = true;
      pullBtn.textContent = '⏳ Загрузка...';
      try {
        const cnt = await pullRepoTree();
        toast(`Загружено файлов: ${cnt}`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        pullBtn.disabled = false;
        pullBtn.textContent = '📥 Pull в проект';
      }
    };
  }

  const pushBtn = container.querySelector('#btnGhPush');
  if (pushBtn) {
    pushBtn.onclick = async () => {
      const msg = await dialogPrompt('Текст коммита:', `Update ${Storage.state.activeProject}`);
      if (!msg) return;
      pushBtn.disabled = true;
      pushBtn.textContent = '⏳ Отправка...';
      try {
        const sha = await pushWorkspaceAtomically(msg);
        toast(`Отправлено [${sha}]`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        pushBtn.disabled = false;
        pushBtn.textContent = '☁️ Push из workspace';
      }
    };
  }

  const historyBtn = container.querySelector('#btnGhHistory');
  if (historyBtn) {
    historyBtn.onclick = async () => {
      historyBtn.disabled = true;
      historyBtn.textContent = '⏳...';
      try {
        ghCommits = await getBranchCommits();
        refreshGithubTab();
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        historyBtn.disabled = false;
        historyBtn.textContent = '🕒 История коммитов';
      }
    };
  }

  container.querySelectorAll('.btn-gh-checkout').forEach(btn => {
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = '⏳...';
      try {
        const cnt = await pullRepoTree(btn.dataset.sha);
        toast(`Файлы загружены (${cnt} шт.)`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '📥 Взять в проект';
      }
    };
  });

  container.querySelectorAll('.btn-gh-rollback').forEach(btn => {
    btn.onclick = async () => {
      if (!(await dialogConfirm('Откатить ветку к этому коммиту?', { danger: true, okText: 'Откатить' }))) return;
      btn.disabled = true;
      btn.textContent = '⏳...';
      try {
        const newSha = await rollbackBranchTo(btn.dataset.sha);
        toast(`Ветка откачена (коммит [${newSha}])`, 'success');
        ghCommits = await getBranchCommits();
        refreshGithubTab();
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '⏪ Откатить ветку';
      }
    };
  });
}

function openGithubModal() {
  const gh = Storage.state.github;

  const overlay = document.createElement('div');
  overlay.className = 'modal open';
  overlay.dataset.dynamicModal = 'true';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <span>Настройки GitHub</span>
        <button class="btn-icon" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Personal Access Token (classic или fine-grained с правами Contents)</label>
          <input type="password" class="input" id="ghToken" value="${escapeHtml(gh.token)}" placeholder="ghp_..." />
        </div>
        <div class="form-group">
          <div class="row-group" style="justify-content:space-between;">
            <label class="form-label" style="margin:0;">Репозиторий (owner/repo)</label>
            <button type="button" class="btn btn-sm" id="btnLoadRepos">🔄 Загрузить мои репозитории</button>
          </div>
          <input type="text" class="input" id="ghRepo" list="ghReposList" value="${escapeHtml(gh.repo)}" placeholder="username/repo" />
          <datalist id="ghReposList"></datalist>
        </div>
        <div class="form-group">
          <div class="row-group" style="justify-content:space-between;">
            <label class="form-label" style="margin:0;">Ветка</label>
            <button type="button" class="btn btn-sm" id="btnLoadBranches">🔄 Загрузить ветки</button>
          </div>
          <input type="text" class="input" id="ghBranch" list="ghBranchesList" value="${escapeHtml(gh.branch || 'main')}" placeholder="main" />
          <datalist id="ghBranchesList"></datalist>
        </div>
        <div class="form-group">
          <label class="form-label">Папка в репозитории (пусто = корень)</label>
          <input type="text" class="input" id="ghRootPath" value="${escapeHtml(gh.rootPath || '')}" placeholder="например, frontend/" />
        </div>
        <label class="row-group" style="cursor:pointer;">
          <input type="checkbox" id="ghAutoPush" ${gh.autoPush ? 'checked' : ''} /> Авто-пуш в GitHub при утверждении файлов в чате
        </label>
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

  const applyTempToken = () => {
    const t = overlay.querySelector('#ghToken').value.trim();
    if (!t) throw new Error('Сначала введите GitHub Token');
    Storage.state.github.token = t;
  };

  overlay.querySelector('#btnLoadRepos').onclick = async () => {
    const btn = overlay.querySelector('#btnLoadRepos');
    btn.disabled = true;
    btn.textContent = '⏳...';
    try {
      applyTempToken();
      const repos = await getUserRepos();
      const dl = overlay.querySelector('#ghReposList');
      dl.innerHTML = repos.map(r => `<option value="${escapeHtml(r)}"></option>`).join('');
      toast(`Загружено репозиториев: ${repos.length}. Выберите из списка.`, 'success');
      overlay.querySelector('#ghRepo').focus();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Загрузить мои репозитории';
    }
  };

  overlay.querySelector('#btnLoadBranches').onclick = async () => {
    const btn = overlay.querySelector('#btnLoadBranches');
    btn.disabled = true;
    btn.textContent = '⏳...';
    try {
      applyTempToken();
      const repo = overlay.querySelector('#ghRepo').value.trim();
      if (!repo) throw new Error('Сначала укажите репозиторий');
      const branches = await getRepoBranches(repo);
      const dl = overlay.querySelector('#ghBranchesList');
      dl.innerHTML = branches.map(b => `<option value="${escapeHtml(b)}"></option>`).join('');
      toast(`Найдено веток: ${branches.length}`, 'success');
      overlay.querySelector('#ghBranch').focus();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Загрузить ветки';
    }
  };

  overlay.querySelector('#btnSave').onclick = () => {
    Storage.state.github.token = overlay.querySelector('#ghToken').value.trim();
    Storage.state.github.repo = overlay.querySelector('#ghRepo').value.trim();
    Storage.state.github.branch = overlay.querySelector('#ghBranch').value.trim() || 'main';
    Storage.state.github.rootPath = overlay.querySelector('#ghRootPath').value.trim();
    Storage.state.github.autoPush = overlay.querySelector('#ghAutoPush').checked;
    Storage.save();
    toast('Настройки GitHub сохранены', 'success');
    close();
    refreshGithubTab();
  };
}

