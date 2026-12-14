// ==========================================
// СТРАНИЦА: ФАЙЛЫ ПРОЕКТА
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ProjectFS } from '/Prism/core/project-fs.js';
import { $, escapeHtml } from '/Prism/tools/dom.js';
import { toast } from '/Prism/tools/toast.js';
import { dialogConfirm } from '/Prism/components/dialog.js';

const tokens = (s) => Math.ceil((s || '').length / 3.5);
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
const MAX_BYTES = 1500000;

let filter = '';
let editing = null;

export function renderFilesModal(onUpdated) {
  const pName = Storage.state.activeProject;
  const proj = ProjectFS.active();
  const work = Storage.state.workspace[pName] || {};
  filter = '';
  editing = null;

  const body = $('filesModalBody');
  if (!body) return;

  body.innerHTML = `
    <div class="row-group">
      <button class="btn btn-sm btn-primary" id="btnUploadFiles">📂 Загрузить файлы</button>
      <input type="file" id="fileUploader" multiple hidden />
      <input type="search" class="input" id="fileFilter" placeholder="Поиск по файлам..." style="flex:1; min-width:140px;" />
      <button class="btn btn-sm" id="btnSelAll">Выбрать все</button>
      <button class="btn btn-sm" id="btnSelNone">Снять все</button>
    </div>
    <div class="files-summary" id="filesSummary" style="font-size:13px; color:var(--text-muted); padding:4px 2px;"></div>
    <div id="filesList" class="files-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    <div class="drop-hint" style="border:1px dashed var(--border-strong); border-radius:var(--r-md); padding:10px; text-align:center; font-size:12px; color:var(--text-muted);">
      Перетащите файлы сюда, чтобы добавить их в проект
    </div>
    <h4 style="font-size:13px; color:var(--text-muted); font-weight:600; margin-top:4px;">Утвержденная рабочая папка (workspace/${escapeHtml(pName)}/)</h4>
    <div id="filesWork"></div>
    <h4 style="font-size:13px; color:var(--text-muted); font-weight:600; margin-top:4px;">Бэкапы по нейросетям (backups/)</h4>
    <div id="filesBackups"></div>
  `;

  const list = $('filesList');

  const renderList = () => {
    const q = filter.trim().toLowerCase();
    const entries = Object.entries(proj.files).filter(([p]) => !q || p.toLowerCase().includes(q));
    const all = Object.values(proj.files);
    const selTokens = all.filter((f) => f.selected).reduce((s, f) => s + tokens(f.content), 0);

    $('filesSummary').innerHTML =
      `Выбрано <b>${all.filter((f) => f.selected).length}</b> из ${all.length} · контекст ≈ ` +
      `<b class="${selTokens > 30000 ? 'warn-text' : ''}">${fmt(selTokens)}</b> токенов` +
      (selTokens > 30000 ? ' — много, ответы будут дорогими и медленными' : '');

    if (!entries.length) {
      list.innerHTML = `<p class="muted">${all.length ? 'Ничего не найдено.' : 'Папка пуста. Загрузите файлы или попросите ИИ их создать.'}</p>`;
      return;
    }

    list.innerHTML = entries.map(([path, info]) => {
      const p = escapeHtml(path);
      const row = `
        <div class="file-row" style="display:flex; align-items:center; gap:8px; background:var(--bg-surface); border:1px solid var(--border); padding:7px 10px; border-radius:var(--r-sm);">
          <label class="row-group file-row-main" style="flex:1; min-width:0; display:flex; align-items:center; gap:8px;">
            <input type="checkbox" class="chk-ctx" data-path="${p}" ${info.selected ? 'checked' : ''} style="width:auto;" />
            <span class="file-name" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${p}</span>
          </label>
          <span class="muted file-meta" style="font-size:11px; white-space:nowrap;">≈ ${fmt(tokens(info.content))} ток.</span>
          <button class="btn btn-sm btn-edit" data-path="${p}">${editing === path ? 'Закрыть' : 'Открыть'}</button>
          <button class="btn btn-sm btn-danger btn-del-proj" data-path="${p}">Удалить</button>
        </div>`;
      const editor = editing === path ? `
        <div class="file-editor" style="display:flex; flex-direction:column; gap:8px; margin:-2px 0 6px;">
          <textarea class="textarea file-edit-area" rows="12" spellcheck="false" style="font-family:ui-monospace,Menlo,Consolas,monospace; font-size:12.5px; min-height:200px;">${escapeHtml(info.content)}</textarea>
          <div class="row-group">
            <button class="btn btn-sm btn-success btn-save-file" data-path="${p}">Сохранить</button>
            <button class="btn btn-sm btn-cancel-file">Отмена</button>
          </div>
        </div>` : '';
      return row + editor;
    }).join('');
  };

  const renderExtra = () => {
    const w = Object.keys(work);
    $('filesWork').innerHTML = w.length
      ? w.map((p) => `<span class="badge" style="display:inline-block; margin:2px;">✅ ${escapeHtml(p)}</span>`).join('')
      : '<p class="muted">Нет утвержденных файлов.</p>';
    const b = Object.entries(Storage.state.backups);
    $('filesBackups').innerHTML = b.length
      ? b.map(([m, l]) => `<div class="muted" style="font-size:12px;">📦 <b>${escapeHtml(m)}</b>: версий — ${l.length}</div>`).join('')
      : '<p class="muted">Бэкапов пока нет.</p>';
  };

  const addFiles = async (fileList) => {
    let added = 0;
    for (const file of fileList) {
      if (file.size > MAX_BYTES || (file.type && file.type.startsWith('image/'))) {
        toast(`Пропущен (не текст или слишком большой): ${file.name}`, 'error');
        continue;
      }
      ProjectFS.saveToProject(file.name, await file.text(), true);
      added++;
    }
    if (added) toast(`Добавлено файлов: ${added}`, 'success');
    if (onUpdated) onUpdated();
    renderList();
  };

  const setAll = (val) => {
    Object.values(proj.files).forEach((f) => (f.selected = val));
    Storage.save();
    if (onUpdated) onUpdated();
    renderList();
  };

  $('btnUploadFiles').onclick = () => $('fileUploader').click();
  $('fileUploader').onchange = (e) => addFiles(e.target.files);
  $('fileFilter').oninput = (e) => { filter = e.target.value; renderList(); };
  $('btnSelAll').onclick = () => setAll(true);
  $('btnSelNone').onclick = () => setAll(false);

  body.ondragover = (e) => { e.preventDefault(); body.classList.add('dragging'); };
  body.ondragleave = (e) => { if (e.target === body) body.classList.remove('dragging'); };
  body.ondrop = (e) => {
    e.preventDefault();
    body.classList.remove('dragging');
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  };

  list.onchange = (e) => {
    const chk = e.target.closest('.chk-ctx');
    if (!chk) return;
    proj.files[chk.dataset.path].selected = chk.checked;
    Storage.save();
    if (onUpdated) onUpdated();
    renderList();
  };

  list.onclick = async (e) => {
    const edit = e.target.closest('.btn-edit');
    const del = e.target.closest('.btn-del-proj');
    const save = e.target.closest('.btn-save-file');
    const cancel = e.target.closest('.btn-cancel-file');
    if (edit) {
      editing = editing === edit.dataset.path ? null : edit.dataset.path;
      renderList();
    } else if (cancel) {
      editing = null;
      renderList();
    } else if (save) {
      const path = save.dataset.path;
      proj.files[path].content = list.querySelector('.file-edit-area').value;
      Storage.save();
      editing = null;
      toast(`Сохранено: ${path}`, 'success');
      if (onUpdated) onUpdated();
      renderList();
    } else if (del) {
      if (!(await dialogConfirm(`Удалить файл ${del.dataset.path} из проекта?`, { danger: true, okText: 'Удалить' }))) return;
      delete proj.files[del.dataset.path];
      Storage.save();
      if (onUpdated) onUpdated();
      renderList();
    }
  };

  renderList();
  renderExtra();
}