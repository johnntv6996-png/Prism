// ==========================================
// ТОЧКА ВХОДА (ADAPTIVE WORKSPACE)
// ==========================================

import { Storage } from '../core/storage.js';
import { ChatStore } from '../core/chat-store.js';
import { ProjectFS } from '../core/project-fs.js';
import { Capabilities } from '../core/capabilities.js';
import { getTheme, applyTheme, cycleTheme, THEME_LABEL } from '../tools/theme.js';
import { $, escapeHtml } from '../tools/dom.js';
import { toast } from '../tools/toast.js';
import { renderIcons } from '../tools/icons.js';
import { startVoiceInput } from '../tools/voice-input.js';
import { dialogPrompt, dialogConfirm } from '../components/dialog.js';
import { bindModalClose, openModal, closeModal } from '../components/modal.js';
import { ChatPage } from '../pages/chat.js';
import { SettingsPage } from '../pages/settings.js';

function updateFilesBadge() {
  const proj = ProjectFS.active();
  const files = Object.values(proj.files || {});
  const selectedCount = files.filter(f => f.selected).length;

  const topBadge = $('filesCountBadge');
  if (topBadge) {
    topBadge.textContent = files.length ? `Файлы (${selectedCount}/${files.length})` : 'Файлы';
  }

  const pill = $('activeFilesPill');
  if (pill) {
    if (selectedCount > 0) {
      pill.style.display = 'inline-flex';
      pill.textContent = `📎 ${selectedCount} в контексте`;
    } else {
      pill.style.display = 'none';
    }
  }
}

function syncCapabilitiesUI() {
  const union = Capabilities.getActiveUnion();
  const popup = $('composerPopup');
  const pillsHost = $('activeCapsPills');

  if (popup) {
    let capItems = '';
    if (union.includes('thinking')) {
      const on = Capabilities.activeToggles.thinking;
      capItems += `<button type="button" data-cap-toggle="thinking">🧠 Глубокое мышление: <b>${on ? 'ВКЛ' : 'ВЫКЛ'}</b></button>`;
    }
    if (union.includes('webSearch')) {
      const on = Capabilities.activeToggles.webSearch;
      capItems += `<button type="button" data-cap-toggle="webSearch">🌐 Веб-поиск: <b>${on ? 'ВКЛ' : 'ВЫКЛ'}</b></button>`;
    }

    popup.innerHTML = `
      <button type="button" data-cact="attach">📎 Прикрепить файл</button>
      <button type="button" data-cact="files">📂 Файлы проекта</button>
      <button type="button" data-cact="instr">📝 Инструкции проекта</button>
      ${capItems}
      <button type="button" data-cact="clear" class="danger">🧹 Очистить текст</button>
    `;
  }

  if (pillsHost) {
    const activePills = new Array();
    if (Capabilities.activeToggles.thinking && union.includes('thinking')) {
      activePills.push(`<span class="ctx-pill" data-cap-off="thinking">🧠 Мышление ✕</span>`);
    }
    if (Capabilities.activeToggles.webSearch && union.includes('webSearch')) {
      activePills.push(`<span class="ctx-pill" data-cap-off="webSearch">🌐 Поиск ✕</span>`);
    }
    pillsHost.innerHTML = activePills.join('');
    pillsHost.querySelectorAll('[data-cap-off]').forEach(el => {
      el.onclick = () => {
        Capabilities.toggleRuntimeFlag(el.dataset.capOff);
        syncCapabilitiesUI();
      };
    });
  }
}

function updateProjectSelector() {
  const sel = $('projectSelect');
  if (!sel) return;
  const names = ProjectFS.listNames();
  sel.innerHTML = names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  sel.value = Storage.state.activeProject;
}

function init() {
  Storage.init();
  ChatStore.init();
  ProjectFS.ensure(Storage.state.activeProject);

  applyTheme(getTheme());
  const themeLabel = $('themeLabel');
  if (themeLabel) themeLabel.textContent = THEME_LABEL[getTheme()];

  renderIcons();

  ChatPage.init();
  SettingsPage.init();

  bindGlobalEvents();
  updateProjectSelector();
  updateTopSelectors();
  updateFilesBadge();
  syncCapabilitiesUI();
  ChatPage.renderAll();
  renderSidebar();

  window.__chatPage = ChatPage;
  window.__updateTopSelectors = updateTopSelectors;
  window.__updateFilesBadge = updateFilesBadge;
  window.__syncCapabilitiesUI = syncCapabilitiesUI;
  window.__prismReady = true;

  if (!Storage.state.models.length) {
    toast('Добавьте провайдера и загрузите модели в Настройках', 'info', 5000);
  }
}

function updateTopSelectors() {
  const prevPrimary = $('primaryModel')?.value || '';
  const prevDev = $('devModel')?.value || '';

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
}

function findChatMatch(chat, q) {
  if (!q) return { matched: true, snippet: '' };
  if (chat.title.toLowerCase().includes(q)) return { matched: true, snippet: '' };

  const msgs = chat.messages || new Array();
  for (let i = msgs.length - 1; i >= 0; i--) {
    const text = String(msgs.at(i).text || '');
    const idx = text.toLowerCase().indexOf(q);
    if (idx !== -1) {
      const start = Math.max(0, idx - 18);
      const end = Math.min(text.length, idx + q.length + 32);
      const raw = (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
      return { matched: true, snippet: raw };
    }
  }
  return { matched: false, snippet: '' };
}

function exportChatToTxt(chat) {
  const msgs = chat.messages || new Array();
  if (!msgs.length) {
    toast('В этом чате пока нет сообщений', 'error');
    return;
  }
  const header = `ПРОЕКТ: ${Storage.state.activeProject}\nЧАТ: ${chat.title}\nЭКСПОРТИРОВАНО: ${new Date().toLocaleString('ru-RU')}\n${'='.repeat(50)}\n\n`;
  const body = msgs.map(m => `[${m.time || ''}] ${m.title || m.roleClass}:\n${m.text}`).join(`\n\n${'-'.repeat(40)}\n\n`);
  const blob = new Blob(new Array(header + body), { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const safeTitle = String(chat.title || 'chat').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  a.download = `${safeTitle}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
  toast('Чат экспортирован в .txt', 'success');
}

function renderSidebar() {
  const listEl = $('chatList');
  if (!listEl) return;

  const q = String($('chatSearch')?.value || '').trim().toLowerCase();
  const projectChats = ChatStore.forProject(Storage.state.activeProject);
  const entries = new Array();
  for (const c of projectChats) {
    const res = findChatMatch(c, q);
    if (res.matched) entries.push({ chat: c, snippet: res.snippet });
  }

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

  entries.forEach(({ chat: c, snippet }) => {
    const g = groupLabel(c);
    if (g !== lastGroup) {
      html += `<div class="chat-group">${g}</div>`;
      lastGroup = g;
    }
    const sub = snippet
      ? `<div class="text-muted" style="font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:2px;">${escapeHtml(snippet)}</div>`
      : '';
    html += `
      <div class="chat-item ${c.id === ChatStore.activeId ? 'active' : ''}" data-id="${c.id}">
        <div style="flex:1; min-width:0;">
          <div class="chat-item-title">${escapeHtml(c.title)}</div>
          ${sub}
        </div>
        <button class="chat-more-btn" data-more="${c.id}" title="Действия">⋯</button>
      </div>`;
  });

  listEl.innerHTML = html || '<div class="empty-state">Ничего не найдено</div>';
  renderIcons();

  listEl.querySelectorAll('.chat-item').forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest('.chat-more-btn')) return;
      ChatStore.activeId = el.dataset.id;
      renderSidebar();
      ChatPage.renderAll();
      if (window.innerWidth <= 768) closeSidebar();
    };
  });

  listEl.querySelectorAll('.chat-more-btn').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const id = btn.dataset.more;
      const rect = btn.getBoundingClientRect();
      openChatPopup(id, rect);
    };
  });
}

function openChatPopup(chatId, rect) {
  const popup = document.getElementById('chatPopup');
  if (!popup) return;

  popup.dataset.chatId = chatId;
  popup.classList.add('open');

  const left = Math.min(rect.left, window.innerWidth - 180);
  const top = rect.bottom + 4;
  popup.style.left = left + 'px';
  popup.style.top = top + 'px';

  const close = () => {
    popup.classList.remove('open');
    document.removeEventListener('click', close, true);
  };

  setTimeout(() => {
    document.addEventListener('click', close, true);
  }, 10);

  popup.onclick = async (e) => {
    const action = e.target.dataset.action;
    if (!action) return;

    const chat = ChatStore.chats.find(c => c.id === chatId);
    if (!chat) return;

    popup.classList.remove('open');

    if (action === 'rename') {
      const name = await dialogPrompt('Новое название чата:', chat.title);
      if (name) {
        ChatStore.rename(chatId, name);
        renderSidebar();
      }
    } else if (action === 'export') {
      exportChatToTxt(chat);
    } else if (action === 'files') {
      ChatStore.activeId = chatId;
      renderSidebar();
      ChatPage.renderAll();
      import('../pages/files.js').then(({ renderFilesModal }) => {
        renderFilesModal(() => { updateTopSelectors(); updateFilesBadge(); });
        openModal('filesModal');
      });
    } else if (action === 'delete') {
      if (!(await dialogConfirm(`Удалить чат «${chat.title}»?`, { danger: true, okText: 'Удалить' }))) return;
      ChatStore.remove(chatId);
      renderSidebar();
      ChatPage.renderAll();
    }
  };
}

function openProjectSettingsModal() {
  const proj = ProjectFS.active();
  const titleEl = $('projectModalTitle');
  const inp = $('projectInstructionsInput');
  if (titleEl) titleEl.textContent = `Проект: ${Storage.state.activeProject}`;
  if (inp) inp.value = proj.instructions || '';
  openModal('projectModal');
}

function openSidebar() {
  const sb = $('sidebar');
  if (!sb) return;
  if (window.innerWidth <= 768) {
    sb.classList.add('open');
    $('sidebarBackdrop')?.classList.add('open');
  } else {
    sb.classList.remove('collapsed');
  }
}

function closeSidebar() {
  const sb = $('sidebar');
  if (!sb) return;
  if (window.innerWidth <= 768) {
    sb.classList.remove('open');
    $('sidebarBackdrop')?.classList.remove('open');
  } else {
    sb.classList.add('collapsed');
  }
}

function bindGlobalEvents() {
  const openBtn = $('btnOpenSidebar');
  if (openBtn) openBtn.onclick = openSidebar;
  const closeBtn = $('btnCloseSidebar');
  if (closeBtn) closeBtn.onclick = closeSidebar;
  const backdrop = $('sidebarBackdrop');
  if (backdrop) backdrop.onclick = closeSidebar;

  const brandLogo = $('brandLogo');
  if (brandLogo) {
    brandLogo.onclick = () => {
      if ($('sidebar')?.classList.contains('collapsed')) openSidebar();
    };
  }

  const projSel = $('projectSelect');
  if (projSel) {
    projSel.onchange = (e) => {
      ProjectFS.setActive(e.target.value);
      ChatStore.active();
      updateFilesBadge();
      renderSidebar();
      ChatPage.renderAll();
      toast(`Активный проект: ${e.target.value}`);
    };
  }

  const newProjBtn = $('btnNewProject');
  if (newProjBtn) {
    newProjBtn.onclick = async () => {
      const name = await dialogPrompt('Название нового проекта:');
      if (!name) return;
      try {
        ProjectFS.createProject(name);
        ChatStore.create('Новый чат', name);
        updateProjectSelector();
        updateFilesBadge();
        renderSidebar();
        ChatPage.renderAll();
        toast(`Проект «${name}» создан`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  const projSettingsBtn = $('btnProjectSettings');
  if (projSettingsBtn) projSettingsBtn.onclick = openProjectSettingsModal;

  const saveProjBtn = $('btnSaveProject');
  if (saveProjBtn) {
    saveProjBtn.onclick = () => {
      ProjectFS.setInstructions($('projectInstructionsInput')?.value || '');
      closeModal('projectModal');
      toast('Инструкции проекта сохранены', 'success');
    };
  }

  const delProjBtn = $('btnDeleteProject');
  if (delProjBtn) {
    delProjBtn.onclick = async () => {
      const cur = Storage.state.activeProject;
      if (!(await dialogConfirm(`Удалить проект «${cur}» и его файлы?`, { danger: true, okText: 'Удалить' }))) return;
      try {
        ProjectFS.deleteProject(cur);
        ChatStore.active();
        updateProjectSelector();
        updateFilesBadge();
        renderSidebar();
        ChatPage.renderAll();
        closeModal('projectModal');
        toast(`Проект «${cur}» удалён`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  const newChatBtn = $('btnNewChat');
  if (newChatBtn) {
    newChatBtn.onclick = () => {
      ChatStore.create('Новый чат', Storage.state.activeProject);
      renderSidebar();
      ChatPage.renderAll();
      if (window.innerWidth <= 768) closeSidebar();
    };
  }

  const search = $('chatSearch');
  if (search) search.oninput = renderSidebar;

  const themeBtn = $('btnTheme');
  if (themeBtn) {
    themeBtn.onclick = () => {
      const mode = cycleTheme();
      if ($('themeLabel')) $('themeLabel').textContent = THEME_LABEL[mode];
    };
  }

  const modeSelect = $('modeSelect');
  if (modeSelect) {
    modeSelect.onchange = (e) => {
      const devModel = $('devModel');
      const twoModels = e.target.value === 'chain' || e.target.value === 'opponents';
      if (devModel) devModel.style.display = twoModels ? 'inline-block' : 'none';
    };
  }

  const sendBtn = $('btnSend');
  if (sendBtn) {
    sendBtn.onclick = () => {
      if (ChatPage.isBusy()) ChatPage.abort();
      else ChatPage.handleSend();
    };
  }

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

  const triggerVoice = () => {
    startVoiceInput((txt) => {
      const input = $('promptInput');
      if (input) {
        input.value += (input.value ? ' ' : '') + txt;
        input.dispatchEvent(new Event('input'));
      }
    });
  };

  const voiceBtn = $('btnVoice');
  if (voiceBtn) voiceBtn.onclick = triggerVoice;

  const openFilesModal = () => {
    if (window.innerWidth <= 768) closeSidebar();
    import('../pages/files.js').then(({ renderFilesModal }) => {
      renderFilesModal(() => { updateTopSelectors(); updateFilesBadge(); });
      openModal('filesModal');
    }).catch(() => {
      toast('Ошибка открытия файлов проекта', 'error');
    });
  };

  const filesBtn = $('btnFiles');
  if (filesBtn) filesBtn.onclick = openFilesModal;

  const activePill = $('activeFilesPill');
  if (activePill) activePill.onclick = openFilesModal;

  const plusBtn = $('btnComposerPlus');
  const compPopup = $('composerPopup');
  const quickUploader = $('quickFileUploader');

  if (plusBtn && compPopup) {
    plusBtn.onclick = (e) => {
      e.stopPropagation();
      syncCapabilitiesUI();
      compPopup.classList.toggle('open');
    };

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#composerPopup') && !e.target.closest('#btnComposerPlus')) {
        compPopup.classList.remove('open');
      }
    });

    compPopup.onclick = (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const act = btn.dataset?.cact;
      const capToggle = btn.dataset?.capToggle;
      compPopup.classList.remove('open');

      if (capToggle) {
        Capabilities.toggleRuntimeFlag(capToggle);
        syncCapabilitiesUI();
        return;
      }

      if (act === 'attach' && quickUploader) {
        quickUploader.click();
      } else if (act === 'files') {
        openFilesModal();
      } else if (act === 'instr') {
        openProjectSettingsModal();
      } else if (act === 'clear' && promptInput) {
        promptInput.value = '';
        promptInput.dispatchEvent(new Event('input'));
        promptInput.focus();
      }
    };
  }

  if (quickUploader) {
    quickUploader.onchange = async (e) => {
      const files = e.target.files;
      if (!files || !files.length) return;
      const chat = ChatStore.active();
      if (!chat.files) chat.files = {};
      const proj = ProjectFS.active();
      let added = 0;

      for (const file of files) {
        if (file.size > 1500000 || (file.type && file.type.startsWith('image/'))) {
          toast(`Пропущен (не текст или слишком большой): ${file.name}`, 'error');
          continue;
        }
        const text = await file.text();
        proj.files[file.name] = { content: text, selected: true };
        chat.files[file.name] = { content: text, selected: true };
        added++;
      }

      if (added) {
        ChatStore.save();
        Storage.save();
        updateFilesBadge();
        toast(`Прикреплено файлов: ${added}`, 'success');
      }
      quickUploader.value = '';
    };
  }

  window.addEventListener('storage-error', (e) => {
    toast(e.detail || 'Ошибка сохранения данных в память браузера', 'error', 4000);
  });

  bindModalClose();
}

init();

