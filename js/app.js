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
