import { Storage } from './storage.js';

export const ProjectFS = {
  ensure(name) {
    if (!Storage.state.projects[name]) {
      Storage.state.projects[name] = { ruleProfile: 'Универсальный', files: {} };
    }
    if (!Storage.state.workspace[name]) {
      Storage.state.workspace[name] = {};
    }
  },

  active() {
    this.ensure(Storage.state.activeProject);
    return Storage.state.projects[Storage.state.activeProject];
  },

  saveToProject(path, content, selected = true) {
    const proj = this.active();
    proj.files[path] = { content, selected };
    Storage.save();
  },

  approveToWorkspace(path, content, modelTitle = 'Manual') {
    const pName = Storage.state.activeProject;
    this.ensure(pName);
    const old = Storage.state.workspace[pName][path] ?? this.active().files[path]?.content;
    if (old !== undefined) {
      this.addBackup(modelTitle, path, old);
    }
    Storage.state.workspace[pName][path] = content;
    this.saveToProject(path, content, true);
  },

  addBackup(modelTitle, path, content) {
    const safeModel = String(modelTitle).replace(/[^a-zA-Z0-9а-яА-Я_.-]/g, '_');
    if (!Storage.state.backups[safeModel]) Storage.state.backups[safeModel] = [];
    Storage.state.backups[safeModel].unshift({
      project: Storage.state.activeProject,
      path,
      content,
      time: new Date().toLocaleString('ru-RU')
    });
    if (Storage.state.backups[safeModel].length > 50) Storage.state.backups[safeModel].pop();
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
    if (!window.JSZip) throw new Error('Библиотека JSZip не загружена (проверьте интернет).');
    const zip = new window.JSZip();
    const pName = Storage.state.activeProject;

    for (const [path, info] of Object.entries(this.active().files)) {
      zip.file(`projects/${pName}/${path}`, info.content);
    }
    for (const [path, content] of Object.entries(Storage.state.workspace[pName] || {})) {
      zip.file(`workspace/${pName}/${path}`, content);
    }
    for (const [model, list] of Object.entries(Storage.state.backups)) {
      list.forEach((b, idx) => {
        const cleanTime = b.time.replace(/[:.,\s]/g, '-');
        zip.file(`backups/${model}/${cleanTime}_${idx}_${b.path.replace(/\//g, '_')}`, b.content);
      });
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${pName}_bundle.zip`;
    a.click();
  }
};

