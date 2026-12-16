// ==========================================
// ТОЧКА СБОРКИ И ИНИЦИАЛИЗАЦИИ ПРИЛОЖЕНИЯ (ТЗ 2.1)
// ==========================================

import { EventBus } from './core/event-bus.js';
import { Storage } from './core/storage.js';
import { HeaderView } from './ui/header-view.js';
import { SidebarView } from './ui/sidebar-view.js';
import { ChatView } from './ui/chat-view.js';
import { ModalsView } from './ui/modals-view.js';

function initToastHost() {
  const host = document.getElementById('toastHost');
  if (!host) return;

  EventBus.on('toast', ({ text, type = 'info' }) => {
    const item = document.createElement('div');
    item.className = `toast-item ${type}`;
    item.textContent = text;
    host.appendChild(item);

    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.25s';
      setTimeout(() => item.remove(), 260);
    }, 3600);
  });
}

function bootstrap() {
  initToastHost();
  Storage.init();

  HeaderView.init();
  SidebarView.init();
  ChatView.init();
  ModalsView.init();
}

bootstrap();
