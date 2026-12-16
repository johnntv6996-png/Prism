// ==========================================
// КОМПОНЕНТ: ЦЕНТРАЛЬНАЯ ЛЕНТА, ВКЛАДКИ ЛС, @УПОМИНАНИЯ, ФАЙЛЫ (ТЗ 6.5–8.2)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';
import { createMessage } from '../entities/message.js';
import { createCheckpoint } from '../entities/checkpoint.js';
import { Orchestrator } from '../engine/orchestrator.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderRichMarkdown(rawText) {
  const text = String(rawText || '');
  if (window.marked) {
    const html = window.marked.parse(text, { breaks: true, gfm: true });
    const tmp = document.createElement('div');
    tmp.innerHTML = html;

    tmp.querySelectorAll('pre').forEach((pre, idx) => {
      const codeEl = pre.querySelector('code');
      const codeText = codeEl ? codeEl.textContent : pre.textContent;
      const langClass = (codeEl?.className || '').match(/language-([\w-]+)/);
      const lang = langClass ? langClass[1] : 'code';

      if (window.hljs && codeEl) {
        try { window.hljs.highlightElement(codeEl); } catch {}
      }

      const wrap = document.createElement('div');
      wrap.className = 'code-block-wrap';
      wrap.innerHTML = `
        <div class="code-block-head">
          <span>${esc(lang)}</span>
          <div class="row-group">
            <button type="button" class="msg-act-btn" data-copy-code="${idx}">Копировать</button>
            <button type="button" class="msg-act-btn" data-dl-code="${idx}" data-lang="${esc(lang)}">Скачать</button>
          </div>
        </div>
      `;
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
    });

    return tmp.innerHTML;
  }
  return `<p style="white-space:pre-wrap;">${esc(text)}</p>`;
}

export const ChatView = {
  init() {
    this.bindComposer();
    this.bindPauseBar();

    EventBus.on('ui:tab-changed', () => { this.renderTabs(); this.renderFeed(); });
    EventBus.on('room:messages-changed', () => { this.renderTabs(); this.renderFeed(); });
    EventBus.on('room:message-streaming', (msg) => this.updateStreamingCard(msg));
    EventBus.on('room:updated', () => this.renderTabs());
    EventBus.on('state:loaded', () => { this.renderTabs(); this.renderFeed(); });
    EventBus.on('state:reset', () => { this.renderTabs(); this.renderFeed(); });
    EventBus.on('room:status', ({ busy }) => {
      const stopBtn = document.getElementById('btnStopGen');
      const sendBtn = document.getElementById('btnSendMsg');
      if (stopBtn) stopBtn.hidden = !busy;
      if (sendBtn) sendBtn.hidden = Boolean(busy);
    });

    this.renderTabs();
    this.renderFeed();
  },

  renderTabs() {
    const tabsEl = document.getElementById('chatTabs');
    if (!tabsEl) return;

    const active = AppState.session.activeTab;
    let html = `
      <button type="button" class="chat-tab ${active === 'room' ? 'active' : ''}" data-tab="room">
        💬 Общая комната
      </button>
    `;

    const privChats = AppState.data.room.privateChats || {};
    for (const [agentId, chat] of Object.entries(privChats)) {
      if (!chat.open) continue;
      const agent = AppState.data.agents.find(a => a.id === agentId);
      if (!agent) continue;
      html += `
        <button type="button" class="chat-tab ${active === agentId ? 'active' : ''}" data-tab="${agentId}">
          <span>🔒 Лично: @${esc(agent.name)}</span>
          <span class="chat-tab-close" data-close-tab="${agentId}" title="Закрыть вкладку">✕</span>
        </button>
      `;
    }

    tabsEl.innerHTML = html;

    tabsEl.querySelectorAll('[data-tab]').forEach(btn => {
      btn.onclick = (e) => {
        if (e.target.closest('[data-close-tab]')) return;
        AppState.setActiveTab(btn.dataset.tab);
      };
    });

    tabsEl.querySelectorAll('[data-close-tab]').forEach(x => {
      x.onclick = (e) => {
        e.stopPropagation();
        const id = x.dataset.closeTab;
        if (AppState.data.room.privateChats[id]) {
          AppState.data.room.privateChats[id].open = false;
          Storage.save();
        }
        if (AppState.session.activeTab === id) AppState.setActiveTab('room');
        else this.renderTabs();
      };
    });
  },
  getActiveMessages() {
    const tab = AppState.session.activeTab;
    if (tab === 'room') return AppState.data.room.messages;
    return AppState.data.room.privateChats?.[tab]?.messages || [];
  },

  updateStreamingCard(msg) {
    const card = document.querySelector(`[data-msg-id="${msg.id}"] .msg-content`);
    if (card) {
      card.innerHTML = renderRichMarkdown(msg.content || '...');
      const feed = document.getElementById('messagesFeed');
      if (feed) feed.scrollTop = feed.scrollHeight;
    }
  },

  renderFeed() {
    const feed = document.getElementById('messagesFeed');
    if (!feed) return;

    const isRoom = AppState.session.activeTab === 'room';
    const msgs = this.getActiveMessages();

    if (!msgs.length) {
      feed.innerHTML = `<div class="text-muted" style="margin:auto; text-align:center;">${
        isRoom
          ? 'Общая комната пуста. Добавьте ИИ справа и напишите сообщение (используйте @all для общего круга).'
          : 'Начните личный диалог 1-на-1. Другие участники комнаты его не увидят.'
      }</div>`;
      return;
    }

    feed.innerHTML = msgs.map(m => {
      if (m.senderType === 'system') {
        return `<div class="msg-card system-note" data-msg-id="${m.id}">${renderRichMarkdown(m.content)}</div>`;
      }

      const isUser = m.senderType === 'user';
      const filesHtml = (m.files || []).map(f => `
        <details class="file-attachment-card">
          <summary class="file-attachment-head">📎 ${esc(f.name)} (${esc(f.ext)})</summary>
          <div class="file-attachment-body">${esc(f.content)}</div>
        </details>
      `).join('');

      return `
        <article class="msg-card ${isUser ? 'user' : 'agent'}" data-msg-id="${m.id}">
          <div class="msg-head">
            <div class="msg-author">
              <span>${isUser ? '👤' : '🤖'} ${esc(m.authorName)}</span>
              ${m.roleName ? `<span class="msg-role-tag">${esc(m.roleName)}</span>` : ''}
              ${m.isJudge ? '<span class="judge-tag">⚖️ Судья</span>' : ''}
              ${m.transferredFromPrivate ? '<span class="msg-role-tag">↪ из ЛС</span>' : ''}
              ${m.isArchived ? '<span class="msg-role-tag">🗜 в архиве</span>' : ''}
            </div>
            <span>${m.time}</span>
          </div>

          <div class="msg-content">${renderRichMarkdown(m.content || '...')}</div>
          ${filesHtml}

          <div class="msg-foot">
            <span>~${m.tokensEstimate || 0} токенов</span>
            <div class="msg-actions">
              <button type="button" class="msg-act-btn" data-mact="copy">Копировать</button>
              <button type="button" class="msg-act-btn" data-mact="edit">✎ Изменить</button>
              ${!isUser ? '<button type="button" class="msg-act-btn" data-mact="regen">↻ Повторить</button>' : ''}
              ${isRoom ? '<button type="button" class="msg-act-btn" data-mact="cp">🚩 Чекпоинт</button>' : ''}
              ${!isRoom ? '<button type="button" class="msg-act-btn" data-mact="to_room">↪ В общую комнату</button>' : ''}
              <button type="button" class="msg-act-btn" data-mact="del">🗑</button>
            </div>
          </div>
        </article>
      `;
    }).join('');

    this.bindFeedActions(feed);
    feed.scrollTop = feed.scrollHeight;
  },

  bindFeedActions(feed) {
    // Копирование и скачивание блоков кода
    feed.querySelectorAll('[data-copy-code]').forEach(btn => {
      btn.onclick = () => {
        const code = btn.closest('.code-block-wrap').querySelector('code').textContent;
        navigator.clipboard.writeText(code);
        EventBus.emit('toast', { text: 'Код скопирован', type: 'success' });
      };
    });

    feed.querySelectorAll('[data-dl-code]').forEach(btn => {
      btn.onclick = () => {
        const code = btn.closest('.code-block-wrap').querySelector('code').textContent;
        const extMap = { javascript: 'js', js: 'js', html: 'html', css: 'css', json: 'json', python: 'py', markdown: 'md' };
        const ext = extMap[btn.dataset.lang.toLowerCase()] || 'txt';
        const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `snippet_${Date.now()}.${ext}`;
        a.click();
        URL.revokeObjectURL(a.href);
      };
    });

    // Действия на карточке сообщения
    feed.querySelectorAll('[data-mact]').forEach(btn => {
      btn.onclick = () => {
        const card = btn.closest('[data-msg-id]');
        const msgId = card.dataset.msgId;
        const list = this.getActiveMessages();
        const msg = list.find(m => m.id === msgId);
        if (!msg) return;

        const act = btn.dataset.mact;
        if (act === 'copy') {
          navigator.clipboard.writeText(msg.content);
          EventBus.emit('toast', { text: 'Текст скопирован', type: 'success' });
        } else if (act === 'edit') {
          const next = prompt('Редактировать текст сообщения:', msg.content);
          if (next !== null) {
            msg.content = next;
            Storage.save();
            this.renderFeed();
          }
        } else if (act === 'regen') {
          Orchestrator.regenerateMessage(msgId);
        } else if (act === 'cp') {
          const cp = createCheckpoint({
            title: `Веха (${msg.authorName})`,
            summary: msg.content.slice(0, 90),
            messageId: msg.id
          });
          AppState.data.room.checkpoints.unshift(cp);
          Storage.save();
          EventBus.emit('toast', { text: 'Чекпоинт зафиксирован', type: 'success' });
        } else if (act === 'to_room') {
          // Перенос итога из ЛС в общую комнату (ТЗ 6.7)
          const transferred = createMessage({
            senderType: 'user',
            authorName: `Пользователь (итог ЛС с @${msg.authorName})`,
            content: msg.content,
            transferredFromPrivate: true
          });
          AppState.data.room.messages.push(transferred);
          Storage.save();
          AppState.setActiveTab('room');
          EventBus.emit('toast', { text: 'Сообщение перенесено в общую комнату', type: 'success' });
        } else if (act === 'del') {
          const idx = list.indexOf(msg);
          if (idx >= 0) list.splice(idx, 1);
          Storage.save();
          this.renderFeed();
        }
      };
    });
  },

  bindPauseBar() {
    const bar = document.getElementById('roundPauseBar');
    const txt = document.getElementById('roundPauseText');

    EventBus.on('room:pause-changed', ({ paused, reason }) => {
      if (!bar) return;
      bar.hidden = !paused;
      if (txt) txt.textContent = reason || 'Раунд приостановлен';
    });

    document.getElementById('btnContinueRound').onclick = () => {
      Orchestrator.continueRound();
    };

    document.getElementById('btnCreateCheckpointFromPause').onclick = () => {
      EventBus.emit('ui:open-checkpoints');
    };
  },

  bindComposer() {
    const input = document.getElementById('chatInput');
    const sendBtn = document.getElementById('btnSendMsg');
    const stopBtn = document.getElementById('btnStopGen');
    const attachBtn = document.getElementById('btnAttachFile');
    const fileInp = document.getElementById('fileInputHidden');
    const filesBar = document.getElementById('attachedFilesBar');
    const mentionPopup = document.getElementById('mentionPopup');

    const renderPendingFiles = () => {
      const files = AppState.session.pendingFiles;
      filesBar.hidden = !files.length;
      filesBar.innerHTML = files.map((f, i) => `
        <span class="attached-chip">
          <span>📎 ${esc(f.name)}</span>
          <button type="button" data-rm-file="${i}">✕</button>
        </span>
      `).join('');
      filesBar.querySelectorAll('[data-rm-file]').forEach(b => {
        b.onclick = () => {
          AppState.session.pendingFiles.splice(Number(b.dataset.rmFile), 1);
          renderPendingFiles();
        };
      });
    };

    attachBtn.onclick = () => fileInp.click();
    fileInp.onchange = async (e) => {
      for (const file of (e.target.files || [])) {
        const dotIdx = file.name.lastIndexOf('.');
        const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '.txt';
        const content = await file.text();
        AppState.session.pendingFiles.push({ name: file.name, ext, content });
      }
      renderPendingFiles();
      fileInp.value = '';
    };

    // Автодополнение @упоминаний (ТЗ 8.1)
    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 160) + 'px';

      const val = input.value;
      const match = val.match(/(?:^|\s)@([a-zA-Zа-яА-ЯёЁ0-9_-]*)$/);
      if (!match) {
        mentionPopup.hidden = true;
        return;
      }

      const q = match[1].toLowerCase();
      const items = [
        { tag: '@all', desc: 'Вызвать всех активных ИИ по кругу' },
        ...AppState.data.room.participants
          .map(p => AppState.data.agents.find(a => a.id === p.agentId))
          .filter(Boolean)
          .map(a => ({ tag: `@${a.name}`, desc: 'Передать слово участнику' }))
      ].filter(x => x.tag.toLowerCase().includes('@' + q));

      if (!items.length) {
        mentionPopup.hidden = true;
        return;
      }

      mentionPopup.hidden = false;
      mentionPopup.innerHTML = items.map(it => `
        <button type="button" data-ins-tag="${esc(it.tag)}">
          <b>${esc(it.tag)}</b> <small class="text-muted">— ${esc(it.desc)}</small>
        </button>
      `).join('');

      mentionPopup.querySelectorAll('[data-ins-tag]').forEach(btn => {
        btn.onclick = () => {
          input.value = val.replace(/@([a-zA-Zа-яА-ЯёЁ0-9_-]*)$/, btn.dataset.insTag + ' ');
          mentionPopup.hidden = true;
          input.focus();
        };
      });
    });

    const submit = () => {
      const text = input.value;
      const files = [...AppState.session.pendingFiles];
      if (!text.trim() && !files.length) return;
      input.value = '';
      input.style.height = 'auto';
      mentionPopup.hidden = true;
      AppState.session.pendingFiles = [];
      renderPendingFiles();
      Orchestrator.handleUserMessage(text, files);
    };

    sendBtn.onclick = submit;
    stopBtn.onclick = () => Orchestrator.abort();

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    });
  }
};



