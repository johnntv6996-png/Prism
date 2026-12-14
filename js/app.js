 // ==========================================
// ТОЧКА ВХОДА
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ChatStore } from '/Prism/core/chat-store.js';
import { ProjectFS } from '/Prism/core/project-fs.js';
import { getTheme, applyTheme, cycleTheme, THEME_LABEL } from '/Prism/tools/theme.js';
import { $, escapeHtml } from '/Prism/tools/dom.js';
import { toast } from '/Prism/tools/toast.js';
import { renderIcons } from '/Prism/tools/icons.js';
import { startVoiceInput } from '/Prism/tools/voice-input.js';
import { dialogPrompt } from '/Prism/components/dialog.js';
import { bindModalClose, openModal } from '/Prism/components/modal.js';
import { ChatPage } from '/Prism/pages/chat.js';
import { SettingsPage } from '/Prism/pages/settings.js';
import { PreviewPage } from '/Prism/pages/preview.js';

// ===== ИНИЦИАЛИЗАЦИЯ =====

function init() {
  // 1. Загружаем настройки
  Storage.init();
  ChatStore.init();
  ProjectFS.ensure(Storage.state.activeProject);

  // 2. Тема
  applyTheme(getTheme());
  const themeLabel = $('themeLabel');
  if (themeLabel) themeLabel.textContent = THEME_LABEL[getTheme()];

  // 3. Рендерим иконки
  renderIcons();

  // 4. Инициализируем страницы
  ChatPage.init();
  SettingsPage.init();
  PreviewPage.init();

  // 5. Привязываем глобальные события
  bindGlobalEvents();

  // 6. Обновляем селекты
  updateTopSelectors();

  // 7. Загружаем чат
  ChatPage.renderAll();

  // 8. Рендерим сайдбар (список чатов)
  renderSidebar();

  // 9. Сохраняем ссылку для preview.js
  window.__chatPage = ChatPage;

  // 10. Флаг готовности
  window.__prismReady = true;

  // 11. Если нет моделей — подсказка
  if (!Storage.state.models.length) {
    toast('Добавьте провайдера и загрузите модели в Настройках', 'info', 5000);
  }
}

// ===== СЕЛЕКТЫ В ШАПКЕ =====

function updateTopSelectors() {
  const prevPrimary = $('primaryModel')?.value || '';
  const prevDev = $('devModel')?.value || '';

  // Проекты
  const projectSelect = $('projectSelect');
  if (projectSelect) {
    projectSelect.innerHTML = Object.keys(Storage.state.projects)
      .map((p) => `<option value="${escapeHtml(p)}" ${p === Storage.state.activeProject ? 'selected' : ''}>${escapeHtml(p)}</option>`)
      .join('');
  }

  // Модели
  const modelOpts = Storage.state.models.length
    ? Storage.state.models.map((m) => {
        const prov = Storage.state.providers.find(p => p.id === m.providerId);
        return `<option value="${m.id}">${escapeHtml(m.name)} (${escapeHtml(prov?.title || '?')})</option>`;
      }).join('')
    : '<option value="">Нет добавленных моделей</option>';

  const primaryModel = $('primaryModel');
  const devModel = $('devModel');
  if (primaryModel) primaryModel.innerHTML = modelOpts;
  if (devModel) devModel.innerHTML = modelOpts;

  if (Storage.state.models.some(m => m.id === prevPrimary)) primaryModel.value = prevPrimary;
  if (Storage.state.models.some(m => m.id === prevDev)) devModel.value = prevDev;
  else if (Storage.state.models.length > 1 && devModel) devModel.selectedIndex = 1;

  // Бейдж файлов
  const files = ProjectFS.active().files;
  const selCnt = Object.values(files).filter((f) => f.selected).length;
  const filesBadge = $('filesBadge');
  if (filesBadge) filesBadge.textContent = `${selCnt}/${Object.keys(files).length}`;
}

// ===== САЙДБАР =====

function renderSidebar() {
  const listEl = $('chatList');
  if (!listEl) return;

  const q = String($('chatSearch')?.value || '').trim().toLowerCase();
  const list = ChatStore.chats.filter((c) => !q || c.title.toLowerCase().includes(q));

  let html = '';
  let lastGroup = '';

  const groupLabel = (chat) => {
    const ts = Number(String(chat.id).replace('chat_', '')) || 0;
    const startToday = new Date().setHours(0, 0, 0, 0);
    const day = 86400000;
    if (ts >= startToday) return 'Сегодня';
    if (ts >= startToday - day) return 'Вчера';
    if (ts >= startToday - 6 * day) return 'На этой неделе';
    return 'Ранее';
  };

  list.forEach((c) => {
    const g = groupLabel(c);
    if (g !== lastGroup) {
      html += `<div class="chat-group">${g}</div>`;
      lastGroup = g;
    }
    html += `
      <div class="chat-item ${c.id === ChatStore.activeId ? 'active' : ''}" data-id="${c.id}">
        <span class="chat-item-title">${escapeHtml(c.title)}</span>
        <button class="chat-act-btn chat-ren-btn" data-ren="${c.id}" title="Переименовать">✎</button>
        <button class="chat-del-btn" data-del="${c.id}" data-icon="trash" title="Удалить"></button>
      </div>`;
  });

  listEl.innerHTML = html || '<div class="chat-empty">Ничего не найдено</div>';
  renderIcons();

  // Обработчики
  listEl.querySelectorAll('.chat-item').forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest('.chat-del-btn') || e.target.closest('.chat-ren-btn')) return;
      ChatStore.activeId = el.dataset.id;
      renderSidebar();
      ChatPage.renderAll();
      closeSidebar();
    };
  });

  listEl.querySelectorAll('.chat-ren-btn').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const chat = ChatStore.chats.find((c) => c.id === btn.dataset.ren);
      const name = await dialogPrompt('Новое название чата:', chat ? chat.title : '');
      if (name) {
        ChatStore.rename(btn.dataset.ren, name);
        renderSidebar();
      }
    };
  });

  listEl.querySelectorAll('.chat-del-btn').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const { dialogConfirm } = await import('/Prism/components/dialog.js');
      if (!(await dialogConfirm('Удалить этот чат?', { danger: true, okText: 'Удалить' }))) return;
      ChatStore.remove(btn.dataset.del);
      renderSidebar();
      ChatPage.renderAll();
    };
  });
}

// ===== САЙДБАР (ОТКРЫТЬ/ЗАКРЫТЬ) =====

function openSidebar() {
  $('sidebar')?.classList.add('open');
  $('sidebarBackdrop')?.classList.add('open');
}

function closeSidebar() {
  $('sidebar')?.classList.remove('open');
  $('sidebarBackdrop')?.classList.remove('open');
}

// ===== ГЛОБАЛЬНЫЕ СОБЫТИЯ =====

function bindGlobalEvents() {
  // Сайдбар
  const openBtn = $('btnOpenSidebar');
  if (openBtn) openBtn.onclick = openSidebar;
  const closeBtn = $('btnCloseSidebar');
  if (closeBtn) closeBtn.onclick = closeSidebar;
  const backdrop = $('sidebarBackdrop');
  if (backdrop) backdrop.onclick = closeSidebar;

  // Новый чат
  const newChatBtn = $('btnNewChat');
  if (newChatBtn) {
    newChatBtn.onclick = () => {
      ChatStore.create();
      renderSidebar();
      ChatPage.renderAll();
      closeSidebar();
    };
  }

  // Поиск по чатам
  const search = $('chatSearch');
  if (search) search.oninput = renderSidebar;

  // Тема
  const themeBtn = $('btnTheme');
  if (themeBtn) {
    themeBtn.onclick = () => {
      const mode = cycleTheme();
      if ($('themeLabel')) $('themeLabel').textContent = THEME_LABEL[mode];
    };
  }

  // Режим (Solo / Команда / Консилиум)
  const modeSelect = $('modeSelect');
  if (modeSelect) {
    modeSelect.onchange = (e) => {
      const devModel = $('devModel');
      if (devModel) devModel.style.display = e.target.value === 'chain' ? 'inline-block' : 'none';
    };
  }

  // Смена проекта
  const projectSelect = $('projectSelect');
  if (projectSelect) {
    projectSelect.onchange = (e) => {
      Storage.state.activeProject = e.target.value;
      ProjectFS.ensure(e.target.value);
      Storage.save();
      updateTopSelectors();
      toast(`Проект: ${e.target.value}`);
    };
  }

  // Новый проект
  const newProjectBtn = $('btnNewProject');
  if (newProjectBtn) {
    newProjectBtn.onclick = async () => {
      const name = await dialogPrompt('Имя новой папки проекта (латиницей):');
      if (name && name.trim()) {
        const clean = name.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        Storage.state.activeProject = clean;
        ProjectFS.ensure(clean);
        Storage.save();
        updateTopSelectors();
        toast(`Создан проект: ${clean}`, 'success');
      }
    };
  }

  // Отправка сообщения
  const sendBtn = $('btnSend');
  if (sendBtn) {
    sendBtn.onclick = () => {
      if (ChatPage.isBusy()) ChatPage.abort();
      else ChatPage.handleSend();
    };
  }

  // Enter в поле ввода
  const promptInput = $('promptInput');
  if (promptInput) {
    promptInput.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        ChatPage.handleSend();
      }
    };
    promptInput.oninput = (e) => {
      e.target.style.height = 'auto';
      e.target.style.height = Math.min(e.target.scrollHeight, 180) + 'px';
    };
  }

  // Пресеты
  const presetsBar = $('presetsBar');
  if (presetsBar) {
    presetsBar.innerHTML = Storage.state.presets
      .map((p, i) => `<button data-preset="${i}">${escapeHtml(p.label)}</button>`)
      .join('');
    presetsBar.onclick = (e) => {
      const idx = e.target.dataset?.preset;
      if (idx !== undefined) {
        const input = $('promptInput');
        if (input) {
          input.value = Storage.state.presets[idx].text;
          input.dispatchEvent(new Event('input'));
          input.focus();
        }
      }
    };
  }

  // Голосовой ввод
  const voiceBtn = $('btnVoice');
  if (voiceBtn) {
    voiceBtn.onclick = () => {
      startVoiceInput((txt) => {
        const input = $('promptInput');
        if (input) {
          input.value += ' ' + txt;
          input.dispatchEvent(new Event('input'));
        }
      });
    };
  }

  // Файлы проекта
  const filesBtn = $('btnFiles');
  if (filesBtn) {
    filesBtn.onclick = () => {
      closeSidebar();
      import('/Prism/pages/files/files.js').then(({ renderFilesModal }) => {
        renderFilesModal(updateTopSelectors);
        openModal('filesModal');
      }).catch(() => {
        toast('Модалка файлов ещё не готова', 'error');
      });
    };
  }

  // Модалки — закрытие по крестику и Escape
  bindModalClose();
}

// ===== СТАРТ =====

init();
