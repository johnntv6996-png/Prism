import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';
import { ChatStore } from '../core/chat_store.js';
import { callAI } from '../services/ai_client.js';
import { buildSandboxHtml } from '../tools/sandbox.js';
import { startVoiceInput } from '../tools/voice_input.js';
import { $, escapeHtml } from './dom.js';
import { renderIcons } from './icons.js';
import { SidebarUI } from './sidebar_ui.js';
import { ChatUI } from './chat_ui.js';
import { renderFilesModal } from './files_modal_ui.js';
import { renderProvidersAccordion, saveProvidersState, bindProvidersEvents } from './settings_providers.js';
import { renderRulesAccordion, saveRulesState, bindRulesEvents } from './settings_rules.js';
import { renderGithubAccordion, saveGithubState, bindGithubEvents } from './settings_github.js';
import { renderDataAccordion, bindDataEvents } from './settings_data.js';

let lastPreviewError = '';

function updateTopSelectors() {
  $('projectSelect').innerHTML = Object.keys(Storage.state.projects)
    .map((p) => `<option value="${escapeHtml(p)}" ${p === Storage.state.activeProject ? 'selected' : ''}>${escapeHtml(p)}</option>`)
    .join('');

  const enabled = Storage.state.providers.filter((p) => p.enabled !== false);
  const opts = enabled.length
    ? enabled.map((p) => `<option value="${p.id}">${escapeHtml(p.title)} (${escapeHtml(p.model || 'нет модели')})</option>`).join('')
    : '<option value="">Нет активных моделей</option>';

  $('primaryModel').innerHTML = opts;
  $('devModel').innerHTML = opts;
  if (enabled.length > 1) $('devModel').selectedIndex = 1;

  const files = ProjectFS.active().files;
  const selCnt = Object.values(files).filter((f) => f.selected).length;
  $('filesBadge').textContent = `${selCnt}/${Object.keys(files).length}`;
}

function openSettingsModal() {
  const container = $('settingsModalBody');
  const saveAll = () => {
    saveProvidersState(container);
    saveRulesState(container);
    saveGithubState(container);
    updateTopSelectors();
  };

  const rerender = () => {
    container.innerHTML =
      renderProvidersAccordion() +
      renderRulesAccordion() +
      renderGithubAccordion() +
      renderDataAccordion();

    bindProvidersEvents(container, rerender);
    bindRulesEvents(container, rerender);
    bindGithubEvents(container, rerender, updateTopSelectors);
    bindDataEvents(container, saveAll, rerender);
    updateTopSelectors();
  };

  rerender();
  $('settingsModal').querySelector('.close-modal').onclick = () => {
    saveAll();
    $('settingsModal').classList.remove('open');
  };
  $('settingsModal').classList.add('open');
}

async function handleSend() {
  const text = $('promptInput').value.trim();
  if (!text) return;
  $('promptInput').value = '';

  const mode = $('modeSelect').value;
  const userMsg = ChatStore.addMessage('user', 'Вы', text);
  ChatUI.append(userMsg, updateTopSelectors);
  SidebarUI.render(() => ChatUI.renderAll(updateTopSelectors));
  ChatStore.pushContext(`ПОЛЬЗОВАТЕЛЬ: ${text}`);

  const statusEl = $('statusBar');
  try {
    if (mode === 'solo') {
      const pId = $('primaryModel').value;
      const prov = Storage.state.providers.find((p) => p.id === pId);
      if (!prov) throw new Error('Выберите активную модель или добавьте её в Настройках.');
      statusEl.textContent = `⏳ ${prov.title} печатает...`;
      const reply = await callAI(pId, 'universal', ChatStore.active().history, (s) => (statusEl.textContent = s));
      const msg = ChatStore.addMessage('developer', prov.title, reply, prov.title);
      ChatUI.append(msg, updateTopSelectors);
      ChatStore.pushContext(`АССИСТЕНТ: ${reply}`);
    } else if (mode === 'chain') {
      const archId = $('primaryModel').value;
      const devId = $('devModel').value;
      const archProv = Storage.state.providers.find((p) => p.id === archId);
      const devProv = Storage.state.providers.find((p) => p.id === devId);
      if (!archProv || !devProv) throw new Error('Выберите модели Архитектора и Разработчика.');

      statusEl.textContent = `⏳ Архитектор (${archProv.title})...`;
      const archReply = await callAI(archId, 'architect', ChatStore.active().history, (s) => (statusEl.textContent = s));
      ChatUI.append(ChatStore.addMessage('architect', `Архитектор: ${archProv.title}`, archReply, archProv.title), updateTopSelectors);
      ChatStore.pushContext(`АРХИТЕКТОР: ${archReply}`);

      statusEl.textContent = `⏳ Разработчик (${devProv.title})...`;
      const devReply = await callAI(devId, 'developer', ChatStore.active().history, (s) => (statusEl.textContent = s));
      ChatUI.append(ChatStore.addMessage('developer', `Разработчик: ${devProv.title}`, devReply, devProv.title), updateTopSelectors);
      ChatStore.pushContext(`РАЗРАБОТЧИК: ${devReply}`);
    } else if (mode === 'compare') {
      const activeProvs = Storage.state.providers.filter((p) => p.enabled !== false && p.apiKeys?.length);
      if (!activeProvs.length) throw new Error('Нет включенных провайдеров с ключами.');
      statusEl.textContent = `⏳ Консилиум (${activeProvs.length} моделей)...`;

      await Promise.all(
        activeProvs.map(async (prov) => {
          try {
            const ans = await callAI(prov.id, 'universal', [`ЗАПРОС: ${text}`]);
            ChatUI.append(ChatStore.addMessage('developer', prov.title, ans, prov.title), updateTopSelectors);
          } catch (e) {
            ChatUI.append(ChatStore.addMessage('developer', prov.title, `Ошибка: ${e.message}`), updateTopSelectors);
          }
        })
      );
    }
    statusEl.textContent = 'Готов к работе';
  } catch (err) {
    statusEl.textContent = `Ошибка: ${err.message}`;
    ChatUI.append(ChatStore.addMessage('developer', 'Система', err.message), updateTopSelectors);
  }
}

function bindGlobalEvents() {
  $('btnOpenSidebar').onclick = () => SidebarUI.open();
  $('btnCloseSidebar').onclick = () => SidebarUI.close();
  $('sidebarBackdrop').onclick = () => SidebarUI.close();

  $('btnNewChat').onclick = () => {
    ChatStore.create();
    SidebarUI.render(() => ChatUI.renderAll(updateTopSelectors));
    ChatUI.renderAll(updateTopSelectors);
    SidebarUI.close();
  };

  $('modeSelect').onchange = (e) => {
    $('devModel').style.display = e.target.value === 'chain' ? 'inline-block' : 'none';
  };

  $('projectSelect').onchange = (e) => {
    Storage.state.activeProject = e.target.value;
    ProjectFS.ensure(e.target.value);
    Storage.save();
    updateTopSelectors();
  };

  $('btnNewProject').onclick = () => {
    const name = prompt('Имя новой папки проекта (латиницей):');
    if (name && name.trim()) {
      const clean = name.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
      Storage.state.activeProject = clean;
      ProjectFS.ensure(clean);
      Storage.save();
      updateTopSelectors();
    }
  };

  $('btnSend').onclick = handleSend;
  $('promptInput').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  $('presetsBar').innerHTML = Storage.state.presets.map((p, i) => `<button data-preset="${i}">${escapeHtml(p.label)}</button>`).join('');
  $('presetsBar').onclick = (e) => {
    const idx = e.target.dataset?.preset;
    if (idx !== undefined) {
      $('promptInput').value = Storage.state.presets[idx].text;
      $('promptInput').focus();
    }
  };

  $('btnVoice').onclick = () => startVoiceInput((txt) => ($('promptInput').value += ' ' + txt));

  $('btnFiles').onclick = () => {
    SidebarUI.close();
    renderFilesModal(updateTopSelectors);
    $('filesModal').classList.add('open');
  };

  $('btnSettings').onclick = () => {
    SidebarUI.close();
    openSettingsModal();
  };

  $('btnPreview').onclick = () => {
    SidebarUI.close();
    lastPreviewError = '';
    $('previewErrorBox').style.display = 'none';
    $('previewFrame').srcdoc = buildSandboxHtml('projects');
    $('previewModal').classList.add('open');
  };

  $('btnToggleMobile').onclick = () => $('previewFrame').classList.toggle('mobile');
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'PREVIEW_ERROR') {
      lastPreviewError = e.data.error;
      $('previewErrorText').textContent = lastPreviewError;
      $('previewErrorBox').style.display = 'flex';
    }
  });

  $('btnFixError').onclick = () => {
    $('previewModal').classList.remove('open');
    $('promptInput').value = `В песочнице возникла ошибка JS: "${lastPreviewError}". Исправь её в файлах проекта.`;
    handleSend();
  };

  document.querySelectorAll('.close-modal').forEach((btn) => {
    if (!btn.closest('#settingsModal')) {
      btn.onclick = () => btn.closest('.modal').classList.remove('open');
    }
  });
}

// Композиция и старт приложения
Storage.init();
ProjectFS.ensure(Storage.state.activeProject);
ChatStore.init();
updateTopSelectors();
SidebarUI.render(() => ChatUI.renderAll(updateTopSelectors));
ChatUI.renderAll(updateTopSelectors);
bindGlobalEvents();
renderIcons();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

