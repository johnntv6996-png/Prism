const CHATS_KEY = 'ai_modular_chats_v1';

export const ChatStore = {
  chats: [],
  activeId: null,

  init() {
    try {
      this.chats = JSON.parse(localStorage.getItem(CHATS_KEY) || '[]');
    } catch {
      this.chats = [];
    }
    if (!this.chats.length) this.create();
    else this.activeId = this.chats[0].id;
  },

  save() {
    localStorage.setItem(CHATS_KEY, JSON.stringify(this.chats));
  },

  active() {
    return this.chats.find((c) => c.id === this.activeId) || this.chats[0];
  },

  create() {
    const id = 'chat_' + Date.now();
    this.chats.unshift({ id, title: 'Новый чат', messages: [], history: [] });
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

  addMessage(roleClass, title, text, modelTitle = '') {
    const chat = this.active();
    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const msg = { roleClass, title, text, modelTitle, time };
    chat.messages.push(msg);
    if (roleClass === 'user' && chat.title === 'Новый чат') {
      chat.title = text.slice(0, 30) + (text.length > 30 ? '...' : '');
    }
    this.save();
    return msg;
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

