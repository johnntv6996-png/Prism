import { ChatStore } from '../core/chat_store.js';
import { $, escapeHtml } from './dom.js';
import { renderIcons } from './icons.js';

export const SidebarUI = {
  open() {
    $('sidebar').classList.add('open');
    $('sidebarBackdrop').classList.add('open');
  },

  close() {
    $('sidebar').classList.remove('open');
    $('sidebarBackdrop').classList.remove('open');
  },

  render(onSelectChat) {
    const listEl = $('chatList');
    listEl.innerHTML = ChatStore.chats
      .map(
        (c) => `
        <div class="chat-item ${c.id === ChatStore.activeId ? 'active' : ''}" data-id="${c.id}">
          <span class="chat-item-title">${escapeHtml(c.title)}</span>
          <button class="chat-del-btn" data-del="${c.id}" data-icon="trash" title="Удалить"></button>
        </div>`
      )
      .join('');

    listEl.querySelectorAll('.chat-item').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('.chat-del-btn')) return;
        ChatStore.activeId = el.dataset.id;
        this.render(onSelectChat);
        if (onSelectChat) onSelectChat();
        this.close();
      };
    });

    listEl.querySelectorAll('.chat-del-btn').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ChatStore.remove(btn.dataset.del);
        this.render(onSelectChat);
        if (onSelectChat) onSelectChat();
      };
    });

    renderIcons();
  }
};
