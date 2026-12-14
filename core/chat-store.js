// ==========================================
// ХРАНИЛИЩЕ ЧАТОВ
// ==========================================

const CHATS_KEY = 'prism_chats_v1';

export const ChatStore = {
  chats: [],
  activeId: null,

  init() {
    try {
      this.chats = JSON.parse(localStorage.getItem(CHATS_KEY) || '[]');
    } catch {
      this.chats = [];
    }
    this.chats.forEach((c) => {
      if (!c.files) c.files = {};
    });
    if (!this.chats.length) this.create();
    else this.activeId = this.chats[0].id;
    this.save();
  },

  save() {
    try {
      localStorage.setItem(CHATS_KEY, JSON.stringify(this.chats));
    } catch (e) {
      window.dispatchEvent(new CustomEvent('storage-error', { detail: e }));
    }
  },

  active() {
    return this.chats.find((c) => c.id === this.activeId) || this.chats[0];
  },

  create() {
    const id = 'chat_' + Date.now();
    this.chats.unshift({
      id,
      title: 'Новый чат',
      messages: [],
      history: [],
      files: {}
    });
    this.activeId = id;
    this.save();
    return id;
  },

  remove(id) {
    this.chats = this.chats.filter((c) => c.id !== id);
    if (!this.chats.length) this.create();
    else if (this.activeId === id) this.activeId = this.chats[0].id;
    this.save();
  },

  rename(id, title) {
    const chat = this.chats.find((c) => c.id === id);
    if (chat && title && title.trim()) {
      chat.title = title.trim().slice(0, 60);
      this.save();
    }
  },

  addMessage(roleClass, title, text, modelTitle = '', group = '') {
    const chat = this.active();
    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const msg = { roleClass, title, text, modelTitle, time };
    if (group) msg.group = group;
    chat.messages.push(msg);
    if (roleClass === 'user' && chat.title === 'Новый чат') {
      chat.title = text.slice(0, 30) + (text.length > 30 ? '...' : '');
    }
    this.save();
    return msg;
  },

  removeMessage(msg) {
    const chat = this.active();
    chat.messages = chat.messages.filter((m) => m !== msg);
    this.save();
  },

  rewindToLastUser() {
    const chat = this.active();
    let mi = -1;
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i].roleClass === 'user') { mi = i; break; }
    }
    if (mi < 0) return null;
    const text = chat.messages[mi].text;
    chat.messages = chat.messages.slice(0, mi);
    let hi = -1;
    for (let i = chat.history.length - 1; i >= 0; i--) {
      if (chat.history[i].startsWith('ПОЛЬЗОВАТЕЛЬ:')) { hi = i; break; }
    }
    if (hi >= 0) chat.history = chat.history.slice(0, hi);
    this.save();
    return text;
  },

  pushContext(line) {
    const chat = this.active();
    chat.history.push(line);
    if (chat.history.length > 8) {
      chat.history = [chat.history[0], ...chat.history.slice(-7)];
    }
    this.save();
  }
};