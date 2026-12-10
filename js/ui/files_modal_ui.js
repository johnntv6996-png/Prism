import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';
import { $, escapeHtml } from './dom.js';

export function renderFilesModal(onUpdated) {
  const pName = Storage.state.activeProject;
  const proj = ProjectFS.active();
  const work = Storage.state.workspace[pName] || {};

  let html = `
    <div class="row-group">
      <button class="small primary" id="btnUploadFiles">📂 Загрузить файлы с устройства</button>
      <input type="file" id="fileUploader" multiple hidden />
    </div>
    <h4>1. Исходники проекта (projects/${escapeHtml(pName)}/) — отметьте для контекста ИИ:</h4>
  `;

  const projEntries = Object.entries(proj.files);
  if (!projEntries.length) html += `<p style="color:var(--text-muted)">Папка пуста.</p>`;
  projEntries.forEach(([path, info]) => {
    html += `
      <div class="row-group" style="justify-content:space-between; background:var(--bg-main); padding:6px 10px; border-radius:8px;">
        <label class="row-group">
          <input type="checkbox" class="chk-ctx" data-path="${escapeHtml(path)}" ${info.selected ? 'checked' : ''} style="width:auto;" />
          <span>${escapeHtml(path)}</span>
        </label>
        <button class="small danger btn-del-proj" data-path="${escapeHtml(path)}">Удалить</button>
      </div>
    `;
  });

  html += `<h4>2. Утвержденная рабочая папка (workspace/${escapeHtml(pName)}/):</h4>`;
  const workEntries = Object.entries(work);
  html += workEntries.length
    ? workEntries.map(([path]) => `<span class="badge" style="display:inline-block; margin:2px;">✅ ${escapeHtml(path)}</span>`).join('')
    : `<p style="color:var(--text-muted)">Нет утвержденных файлов.</p>`;

  html += `<h4>3. Бэкапы по нейросетям (backups/):</h4>`;
  Object.entries(Storage.state.backups).forEach(([model, list]) => {
    html += `<div style="font-size:12px; color:var(--text-muted)">📦 <b>${escapeHtml(model)}</b>: версий — ${list.length}</div>`;
  });

  $('filesModalBody').innerHTML = html;

  $('btnUploadFiles').onclick = () => $('fileUploader').click();
  $('fileUploader').onchange = async (e) => {
    for (const file of e.target.files) {
      ProjectFS.saveToProject(file.name, await file.text(), true);
    }
    if (onUpdated) onUpdated();
    renderFilesModal(onUpdated);
  };

  document.querySelectorAll('.chk-ctx').forEach((chk) => {
    chk.onchange = (e) => {
      proj.files[e.target.dataset.path].selected = e.target.checked;
      Storage.save();
      if (onUpdated) onUpdated();
    };
  });

  document.querySelectorAll('.btn-del-proj').forEach((btn) => {
    btn.onclick = (e) => {
      delete proj.files[e.target.dataset.path];
      Storage.save();
      if (onUpdated) onUpdated();
      renderFilesModal(onUpdated);
    };
  });
}
