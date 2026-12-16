// ==========================================
// ХРАНИЛИЩЕ ЧАТОВ (С ПРИВЯЗКОЙ К ПРОЕКТАМ)
// ==========================================

import { Storage } from './storage.js';

const CHATS_KEY = 'prism_chats_v1';

export const ChatStore = {
  chats: [],
  activeId: null,

  init() {
    try {
      const raw = localStorage.getItem(CHATS_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        this.chats = Array.isArray(data.chats) ? data.chats : [];
        this.activeId = data.activeId || null;
      }
    } catch (e) {
      console.warn('Ошибка чтения чатов:', e);
    }

    const activeProj = Storage.state?.activeProject || 'Мой проект';
    this.chats.forEach(c => {
      if (!c.project) c.project = activeProj;
    });

    if (!this.forProject(activeProj).length) {
      this.create('Новый чат', activeProj);
    } else if (!this.chats.some((c) => c.id === this.activeId && c.project === activeProj)) {
      this.activeId = this.forProject(activeProj)[0].id;
    }
  },

  forProject(projectName) {
    const p = projectName || Storage.state?.activeProject || 'Мой проект';
    return this.chats.filter((c) => (c.project || p) === p);
  },

  save() {
    try {
      localStorage.setItem(CHATS_KEY, JSON.stringify({
        chats: this.chats,
        activeId: this.activeId
      }));
    } catch (e) {
      console.error('Ошибка сохранения чатов:', e);
    }
  },

  create(title = 'Новый чат', project = null) {
    const p = project || Storage.state?.activeProject || 'Мой проект';
    const id = 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
    const chat = { id, project: p, title, messages: [], history: [], files: {} };
    this.chats.unshift(chat);
    this.activeId = id;
    this.save();
    return chat;
  },

  active() {
    const p = Storage.state?.activeProject || 'Мой проект';
    let c = this.chats.find((x) => x.id === this.activeId && (x.project || p) === p);
    if (!c) {
      const list = this.forProject(p);
      c = list[0] || this.create('Новый чат', p);
      this.activeId = c.id;
    }
    return c;
  },

  rename(id, title) {
    const c = this.chats.find((x) => x.id === id);
    if (c && title.trim()) {
      c.title = title.trim();
      this.save();
    }
  },

  remove(id) {
    const p = Storage.state?.activeProject || 'Мой проект';
    this.chats = this.chats.filter((x) => x.id !== id);
    const projChats = this.forProject(p);
    if (!projChats.length) {
      this.create('Новый чат', p);
    } else if (this.activeId === id) {
      this.activeId = projChats[0].id;
    }
    this.save();
  },

  addMessage(roleClass, title, text, modelTitle = '', group = '') {
    const c = this.active();
    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const msg = { roleClass, title, text, modelTitle, group, time };
    c.messages.push(msg);

    if (roleClass === 'user' && c.title === 'Новый чат') {
      c.title = text.slice(0, 36) + (text.length > 36 ? '...' : '');
    }
    this.save();
    return msg;
  },

  removeMessage(msg) {
    const c = this.active();
    const i = c.messages.indexOf(msg);
    if (i >= 0) {
      c.messages.splice(i, 1);
      this.save();
    }
  },

  rewindToLastUser() {
    const c = this.active();
    const ui = c.messages.map((m) => m.roleClass).lastIndexOf('user');
    if (ui < 0) return null;
    const text = c.messages[ui].text;
    c.messages = c.messages.slice(0, ui);
    const hi = c.history.findLastIndex((h) => h.startsWith('ПОЛЬЗОВАТЕЛЬ:'));
    if (hi >= 0) c.history = c.history.slice(0, hi);
    this.save();
    return text;
  },

  pushContext(entry) {
    const c = this.active();
    c.history.push(entry);
    if (c.history.length > 24) c.history.shift();
    this.save();
  }
};
