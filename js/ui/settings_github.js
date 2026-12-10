import { Storage } from '../core/storage.js';
import { getUserRepos, getRepoBranches } from '../services/github_core.js';
import { pullRepoTree, pushWorkspaceAtomically } from '../services/github_sync.js';
import { getBranchCommits, rollbackBranchTo } from '../services/github_history.js';
import { escapeHtml } from './dom.js';

let ghRepos = [];
let ghBranches = [];
let ghCommits = [];

export function renderGithubAccordion() {
  const gh = Storage.state.github;
  return `
    <details class="acc-block">
      <summary class="acc-head">3. GitHub и история версий (Time Machine)</summary>
      <div class="acc-body">
        <div class="row-group">
          <input type="password" id="ghToken" value="${escapeHtml(gh.token)}" placeholder="GitHub Personal Access Token" style="flex:1;" />
          <button class="small primary" id="btnGhConnect">🔗 Подключить</button>
        </div>

        <div class="row-group" style="margin-top:6px;">
          <select id="ghRepoSelect" style="flex:1;">
            <option value="${escapeHtml(gh.repo)}">${gh.repo || '-- Выберите репозиторий --'}</option>
            ${ghRepos.filter((r) => r !== gh.repo).map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('')}
          </select>
          <select id="ghBranchSelect" style="width:130px;">
            <option value="${escapeHtml(gh.branch || 'main')}">${gh.branch || 'main'}</option>
            ${ghBranches.filter((b) => b !== gh.branch).map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('')}
          </select>
        </div>

        <div class="row-group" style="margin-top:6px;">
          <input type="text" id="ghRootPath" value="${escapeHtml(gh.rootPath)}" placeholder="Папка в репо (пусто = корень)" style="flex:1;" />
          <label class="row-group" style="font-size:12px;">
            <input type="checkbox" id="ghAutoPush" ${gh.autoPush ? 'checked' : ''} style="width:auto;" />
            Авто-пуш при утверждении
          </label>
        </div>

        <div class="row-group" style="margin-top:8px;">
          <button class="small" id="btnGhPull">📥 Pull в projects/</button>
          <button class="small success" id="btnGhPush">☁️ Push из workspace/</button>
          <button class="small" id="btnGhHistory">🕒 История коммитов</button>
        </div>

        <div style="display:flex; flex-direction:column; gap:6px; margin-top:8px;">
          ${ghCommits.map((c) => `
            <div style="background:var(--bg-main); padding:8px; border-radius:8px; font-size:12px;">
              <div class="row-group" style="justify-content:space-between;">
                <b>[${c.shortSha}] ${escapeHtml(c.message)}</b>
                <span style="color:var(--text-muted)">${c.date}</span>
              </div>
              <div class="row-group" style="margin-top:6px;">
                <button class="small btn-gh-checkout" data-sha="${c.sha}">📥 Взять в projects/</button>
                <button class="small danger btn-gh-rollback" data-sha="${c.sha}">⏪ Откатить ветку сюда</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </details>
  `;
}

export function saveGithubState(container) {
  Storage.state.github.token = container.querySelector('#ghToken').value.trim();
  Storage.state.github.repo = container.querySelector('#ghRepoSelect').value.trim();
  Storage.state.github.branch = container.querySelector('#ghBranchSelect').value.trim() || 'main';
  Storage.state.github.rootPath = container.querySelector('#ghRootPath').value.trim();
  Storage.state.github.autoPush = container.querySelector('#ghAutoPush').checked;
  Storage.save();
}

export function bindGithubEvents(container, rerender, onUpdated) {
  container.querySelector('#btnGhConnect').onclick = async () => {
    saveGithubState(container);
    try {
      ghRepos = await getUserRepos();
      if (!Storage.state.github.repo && ghRepos.length) Storage.state.github.repo = ghRepos[0];
      if (Storage.state.github.repo) ghBranches = await getRepoBranches(Storage.state.github.repo);
      Storage.save();
      rerender();
    } catch (e) { alert(e.message); }
  };

  container.querySelector('#ghRepoSelect').onchange = async (e) => {
    Storage.state.github.repo = e.target.value;
    Storage.save();
    try { ghBranches = await getRepoBranches(e.target.value); rerender(); } catch {}
  };

  container.querySelector('#btnGhPull').onclick = async () => {
    saveGithubState(container);
    try {
      const cnt = await pullRepoTree();
      if (onUpdated) onUpdated();
      alert(`Загружено файлов в projects/${Storage.state.activeProject}/: ${cnt}`);
    } catch (e) { alert(e.message); }
  };

  container.querySelector('#btnGhPush').onclick = async () => {
    saveGithubState(container);
    const msg = prompt('Текст коммита:', `Update ${Storage.state.activeProject}`);
    if (!msg) return;
    try {
      const sha = await pushWorkspaceAtomically(msg);
      alert(`Отправлено одним коммитом [${sha}]!`);
    } catch (e) { alert(e.message); }
  };

  container.querySelector('#btnGhHistory').onclick = async () => {
    saveGithubState(container);
    try { ghCommits = await getBranchCommits(); rerender(); } catch (e) { alert(e.message); }
  };

  container.querySelectorAll('.btn-gh-checkout').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const cnt = await pullRepoTree(btn.dataset.sha);
        if (onUpdated) onUpdated();
        alert(`Файлы из коммита ${btn.dataset.sha.slice(0, 7)} загружены в projects/ (${cnt} шт.)`);
      } catch (e) { alert(e.message); }
    };
  });

  container.querySelectorAll('.btn-gh-rollback').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm(`Откатить ветку ${Storage.state.github.branch} к коммиту ${btn.dataset.sha.slice(0, 7)}?`)) return;
      try {
        const newSha = await rollbackBranchTo(btn.dataset.sha);
        alert(`Ветка откачена (создан коммит [${newSha}])!`);
      } catch (e) { alert(e.message); }
    };
  });
}
