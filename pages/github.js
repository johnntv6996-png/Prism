// ==========================================
// ВКЛАДКА: GITHUB
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { pullRepoTree, pushWorkspaceAtomically } from '/Prism/services/github-sync.js';
import { getBranchCommits, rollbackBranchTo } from '/Prism/services/github-history.js';
import { escapeHtml } from '/Prism/tools/dom.js';
import { toast } from '/Prism/tools/toast.js';
import { dialogPrompt, dialogConfirm } from '/Prism/components/dialog.js';
import { createCard } from '/Prism/components/card.js';
import { createButton, createIconButton } from '/Prism/components/button.js';

let ghCommits = [];

export function renderGithub() {
  const container = document.createElement('div');
  container.className = 'github-container';

  const gh = Storage.state.github;
  const isConnected = !!gh.token;

  // Карточка подключения
  container.appendChild(createCard({
    title: 'Подключение к GitHub',
    subtitle: isConnected ? 'Токен установлен' : 'Токен не задан',
    actions: [
      createIconButton({ icon: 'edit', title: 'Настроить', onClick: () => openGithubModal() })
    ]
  }));

  if (isConnected) {
    // Карточка репозитория
    container.appendChild(createCard({
      title: `Репозиторий: ${escapeHtml(gh.repo || 'не выбран')}`,
      subtitle: `Ветка: ${escapeHtml(gh.branch || 'main')} · Папка: ${escapeHtml(gh.rootPath || 'корень')}`,
      actions: [
        createIconButton({ icon: 'settings', title: 'Сменить репозиторий', onClick: () => openGithubModal() })
      ]
    }));

    // Кнопки действий
    const actionsGrid = document.createElement('div');
    actionsGrid.className = 'github-actions-grid';
    actionsGrid.innerHTML = `
      <button class="btn btn-sm" id="btnGhPull">📥 Pull в projects/</button>
      <button class="btn btn-sm btn-success" id="btnGhPush">☁️ Push из workspace/</button>
      <button class="btn btn-sm" id="btnGhHistory">🕒 История коммитов</button>
    `;
    container.appendChild(actionsGrid);

    // История коммитов
    if (ghCommits.length) {
      const commitsList = document.createElement('div');
      commitsList.className = 'list';
      commitsList.innerHTML = '<h4 style="font-size:13px;margin:8px 0;">История коммитов</h4>' +
        ghCommits.map(c => `
          <div class="card" style="margin-bottom:6px;">
            <div class="flex" style="justify-content:space-between;">
              <b>[${c.shortSha}] ${escapeHtml(c.message)}</b>
              <span class="text-muted" style="font-size:11px;">${c.date}</span>
            </div>
            <div class="flex gap-8" style="margin-top:6px;">
              <button class="btn btn-sm btn-gh-checkout" data-sha="${c.sha}">📥 Взять в projects/</button>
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
      pullBtn.textContent = '⏳...';
      try {
        const cnt = await pullRepoTree();
        toast(`Загружено файлов: ${cnt}`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        pullBtn.textContent = '📥 Pull в projects/';
      }
    };
  }

  const pushBtn = container.querySelector('#btnGhPush');
  if (pushBtn) {
    pushBtn.onclick = async () => {
      const msg = await dialogPrompt('Текст коммита:', `Update ${Storage.state.activeProject}`);
      if (!msg) return;
      pushBtn.textContent = '⏳...';
      try {
        const sha = await pushWorkspaceAtomically(msg);
        toast(`Отправлено [${sha}]`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        pushBtn.textContent = '☁️ Push из workspace/';
      }
    };
  }

  const historyBtn = container.querySelector('#btnGhHistory');
  if (historyBtn) {
    historyBtn.onclick = async () => {
      historyBtn.textContent = '⏳...';
      try {
        ghCommits = await getBranchCommits();
        refreshGithub();
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        historyBtn.textContent = '🕒 История коммитов';
      }
    };
  }

  container.querySelectorAll('.btn-gh-checkout').forEach(btn => {
    btn.onclick = async () => {
      btn.textContent = '⏳...';
      try {
        const cnt = await pullRepoTree(btn.dataset.sha);
        toast(`Файлы загружены (${cnt} шт.)`, 'success');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.textContent = '📥 Взять в projects/';
      }
    };
  });

  container.querySelectorAll('.btn-gh-rollback').forEach(btn => {
    btn.onclick = async () => {
      if (!(await dialogConfirm('Откатить ветку к этому коммиту?', { danger: true, okText: 'Откатить' }))) return;
      btn.textContent = '⏳...';
      try {
        const newSha = await rollbackBranchTo(btn.dataset.sha);
        toast(`Ветка откачена (коммит [${newSha}])`, 'success');
        ghCommits = await getBranchCommits();
        refreshGithub();
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.textContent = '⏪ Откатить ветку';
      }
    };
  });
}

function refreshGithub() {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(renderGithub());
  bindGithub(body);
}

function openGithubModal() {
  const gh = Storage.state.github;

  const overlay = document.createElement('div');
  overlay.className = 'modal open';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <span>Настройки GitHub</span>
        <button class="btn-icon" id="btnCloseModal">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Personal Access Token</label>
          <input type="password" class="input" id="ghToken" value="${escapeHtml(gh.token)}" placeholder="ghp_..." />
        </div>
        <div class="form-group">
          <label class="form-label">Репозиторий (owner/repo)</label>
          <input type="text" class="input" id="ghRepo" value="${escapeHtml(gh.repo)}" placeholder="username/repo" />
        </div>
        <div class="form-group">
          <label class="form-label">Ветка</label>
          <input type="text" class="input" id="ghBranch" value="${escapeHtml(gh.branch || 'main')}" />
        </div>
        <div class="form-group">
          <label class="form-label">Папка в репозитории (пусто = корень)</label>
          <input type="text" class="input" id="ghRootPath" value="${escapeHtml(gh.rootPath || '')}" placeholder="например, frontend/" />
        </div>
        <label class="flex gap-4"><input type="checkbox" id="ghAutoPush" ${gh.autoPush ? 'checked' : ''} /> Авто-пуш при утверждении</label>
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

  document.getElementById('btnSave').onclick = () => {
    Storage.state.github.token = document.getElementById('ghToken').value.trim();
    Storage.state.github.repo = document.getElementById('ghRepo').value.trim();
    Storage.state.github.branch = document.getElementById('ghBranch').value.trim() || 'main';
    Storage.state.github.rootPath = document.getElementById('ghRootPath').value.trim();
    Storage.state.github.autoPush = document.getElementById('ghAutoPush').checked;
    Storage.save();
    toast('Настройки GitHub сохранены', 'success');
    close();
    refreshGithub();
  };
} 
