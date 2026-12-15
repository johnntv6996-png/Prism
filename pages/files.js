// ==========================================
// СТРАНИЦА: ФАЙЛЫ ПРОЕКТА
// ==========================================

import { Storage } from '../core/storage.js';
import { ChatStore } from '../core/chat-store.js';
import { ProjectFS } from '../core/project-fs.js';
import { $, escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { dialogConfirm } from '../components/dialog.js';

const tokens = (s) => Math.ceil((s || '').length / 3.5);
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n));
const MAX_BYTES = 1500000;

let filter = '';
let editing = null;

export function renderFilesModal(onUpdated) {
  const chat = ChatStore.active();
  if (!chat.files) chat.files = {};
  const proj = ProjectFS.active();

  for (const [k, v] of Object.entries(chat.files)) {
    if (!proj.files[k]) proj.files[k] = { ...v };
  }
  for (const [k, v] of Object.entries(proj.files)) {
    if (!chat.files[k]) chat.files[k] = { ...v };
  }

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
  `;

  const list = $('filesList');

  const syncSave = () => {
    ChatStore.save();
    Storage.save();
    if (onUpdated) onUpdated();
  };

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
      list.innerHTML = `<p class="text-muted">${all.length ? 'Ничего не найдено.' : 'Папка пуста. Загрузите файлы, сделайте Pull из GitHub или попросите ИИ их создать.'}</p>`;
      return;
    }

    list.innerHTML = entries.map(([path, info]) => {
      const p = escapeHtml(path);
      const row = `
        <div class="file-row" style="display:flex; align-items:center; gap:8px; background:var(--bg-surface); border:1px solid var(--border); padding:7px 10px; border-radius:var(--r-sm);">
          <label class="row-group file-row-main" style="flex:1; min-width:0; display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" class="chk-ctx" data-path="${p}" ${info.selected ? 'checked' : ''} style="width:auto;" />
            <span class="file-name" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${p}</span>
          </label>
          <span class="text-muted" style="font-size:11px; white-space:nowrap;">≈ ${fmt(tokens(info.content))} ток.</span>
          <button class="btn btn-sm btn-edit" data-path="${p}">${editing === path ? 'Закрыть' : 'Открыть'}</button>
          <button class="btn btn-sm btn-danger btn-del-proj" data-path="${p}">Удалить</button>
        </div>`;
      const editor = editing === path ? `
        <div class="file-editor" style="display:flex; flex-direction:column; gap:8px; margin:-2px 0 6px;">
          <textarea class="textarea file-edit-area" rows="12" spellcheck="false" style="font-family:var(--font-mono); font-size:12.5px; min-height:200px;">${escapeHtml(info.content)}</textarea>
          <div class="row-group">
            <button class="btn btn-sm btn-success btn-save-file" data-path="${p}">Сохранить</button>
            <button class="btn btn-sm btn-cancel-file">Отмена</button>
          </div>
        </div>` : '';
      return row + editor;
    }).join('');
  };

  const addFiles = async (fileList) => {
    let added = 0;
    for (const file of fileList) {
      if (file.size > MAX_BYTES || (file.type && file.type.startsWith('image/'))) {
        toast(`Пропущен (не текст или слишком большой): ${file.name}`, 'error');
        continue;
      }
      const text = await file.text();
      proj.files[file.name] = { content: text, selected: true };
      chat.files[file.name] = { content: text, selected: true };
      added++;
    }
    if (added) {
      syncSave();
      toast(`Добавлено файлов: ${added}`, 'success');
    }
    renderList();
  };

  const setAll = (val) => {
    Object.values(proj.files).forEach((f) => (f.selected = val));
    Object.values(chat.files).forEach((f) => (f.selected = val));
    syncSave();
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
    const path = chk.dataset.path;
    if (proj.files[path]) proj.files[path].selected = chk.checked;
    if (chat.files[path]) chat.files[path].selected = chk.checked;
    syncSave();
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
      const newVal = list.querySelector('.file-edit-area').value;
      if (proj.files[path]) proj.files[path].content = newVal;
      if (chat.files[path]) chat.files[path].content = newVal;
      syncSave();
      editing = null;
      toast(`Сохранено: ${path}`, 'success');
      renderList();
    } else if (del) {
      const path = del.dataset.path;
      if (!(await dialogConfirm(`Удалить файл ${path} из проекта?`, { danger: true, okText: 'Удалить' }))) return;
      delete proj.files[path];
      delete chat.files[path];
      const pName = Storage.state.activeProject;
      if (Storage.state.workspace[pName]) delete Storage.state.workspace[pName][path];
      syncSave();
      renderList();
    }
  };

  renderList();
}
