// ==========================================
// ФАЙЛОВАЯ СИСТЕМА И ПРОСТРАНСТВА ПРОЕКТОВ
// ==========================================

import { Storage } from './storage.js';
import { toast } from '../tools/toast.js';

export const ProjectFS = {
  ensure(name) {
    if (!name) return;
    if (!Storage.state.projects[name]) {
      Storage.state.projects[name] = {
        name,
        instructions: '',
        ruleProfile: 'Универсальный',
        files: {}
      };
    }
    if (typeof Storage.state.projects[name].instructions !== 'string') {
      Storage.state.projects[name].instructions = '';
    }
    if (!Storage.state.workspace[name]) {
      Storage.state.workspace[name] = {};
    }
  },

  active() {
    this.ensure(Storage.state.activeProject);
    return Storage.state.projects[Storage.state.activeProject];
  },

  listNames() {
    return Object.keys(Storage.state.projects || {});
  },

  createProject(name, instructions = '') {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Название проекта не может быть пустым');
    if (Storage.state.projects[clean]) throw new Error('Проект с таким названием уже существует');
    Storage.state.projects[clean] = {
      name: clean,
      instructions: String(instructions || '').trim(),
      ruleProfile: 'Универсальный',
      files: {}
    };
    Storage.state.workspace[clean] = {};
    Storage.state.activeProject = clean;
    Storage.save();
    return Storage.state.projects[clean];
  },

  setActive(name) {
    if (!Storage.state.projects[name]) return;
    Storage.state.activeProject = name;
    this.ensure(name);
    Storage.save();
  },

  setInstructions(text) {
    const proj = this.active();
    proj.instructions = String(text || '');
    Storage.save();
  },

  deleteProject(name) {
    const names = this.listNames();
    if (names.length <= 1) throw new Error('Нельзя удалить единственный проект');
    delete Storage.state.projects[name];
    delete Storage.state.workspace[name];
    if (Storage.state.activeProject === name) {
      Storage.state.activeProject = this.listNames()[0];
    }
    Storage.save();
  },

  saveToProject(path, content, selected = true) {
    if (!path) return;
    const proj = this.active();
    proj.files[path] = { content, selected };
    Storage.save();
  },

  approveToWorkspace(path, content, modelTitle = 'Manual') {
    if (!path) return;
    const pName = Storage.state.activeProject;
    this.ensure(pName);
    const old = Storage.state.workspace[pName][path] ?? this.active().files[path]?.content;

    if (old !== undefined && old !== content) {
      this.addBackup(modelTitle, path, old);
    }

    Storage.state.workspace[pName][path] = content;
    this.saveToProject(path, content, true);
  },

  addBackup(modelTitle, path, content) {
    if (!content) return;
    const safeModel = String(modelTitle || 'Manual').replace(/[^a-zA-Z0-9а-яА-Я_.-]/g, '_');
    if (!Storage.state.backups[safeModel]) Storage.state.backups[safeModel] = [];

    Storage.state.backups[safeModel].unshift({
      project: Storage.state.activeProject,
      path,
      content,
      time: new Date().toLocaleString('ru-RU')
    });

    if (Storage.state.backups[safeModel].length > 30) {
      Storage.state.backups[safeModel].pop();
    }
    Storage.save();
  },

  getSelectedContext() {
    const proj = this.active();
    const parts = [];
    for (const [path, info] of Object.entries(proj.files)) {
      if (info.selected) {
        parts.push(`--- ФАЙЛ (${Storage.state.activeProject}/${path}) ---\n${info.content}`);
      }
    }
    return parts.length ? parts.join('\n\n') : 'В активном проекте нет отмеченных файлов.';
  },

  async downloadZip() {
    if (!window.JSZip) {
      throw new Error('Библиотека JSZip не загружена.');
    }

    const pName = Storage.state.activeProject;
    const proj = this.active();
    const hasFiles = Object.keys(proj.files).length > 0;
    const hasWorkspace = Object.keys(Storage.state.workspace[pName] || {}).length > 0;
    const hasBackups = Object.keys(Storage.state.backups || {}).length > 0;

    if (!hasFiles && !hasWorkspace && !hasBackups) {
      throw new Error('Проект пуст. Нечего скачивать.');
    }

    const zip = new window.JSZip();

    if (proj.instructions) {
      zip.file(`projects/${pName}/INSTRUCTIONS.md`, proj.instructions);
    }

    for (const [path, info] of Object.entries(proj.files)) {
      zip.file(`projects/${pName}/${path}`, info.content);
    }

    for (const [path, content] of Object.entries(Storage.state.workspace[pName] || {})) {
      zip.file(`workspace/${pName}/${path}`, content);
    }

    for (const [model, list] of Object.entries(Storage.state.backups || {})) {
      list.forEach((b, idx) => {
        const cleanTime = b.time.replace(/[:.,\s]/g, '-');
        const safeName = `${cleanTime}_${idx}_${b.path.replace(/\//g, '_')}`.slice(0, 150);
        zip.file(`backups/${model}/${safeName}`, b.content);
      });
    }

    try {
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${pName}_bundle.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
      toast('Архив успешно скачан', 'success');
    } catch (e) {
      throw new Error(`Ошибка создания ZIP: ${e.message}`);
    }
  }
};
