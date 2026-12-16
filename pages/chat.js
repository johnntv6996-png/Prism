// ==========================================
// СТРАНИЦА: ЧАТ (ADAPTIVE MULTI-AI WORKSPACE)
// ==========================================

import { Storage } from '../core/storage.js';
import { ChatStore } from '../core/chat-store.js';
import { ProjectFS } from '../core/project-fs.js';
import { callAI } from '../services/ai-client.js';
import { pushWorkspaceAtomically } from '../services/github-sync.js';
import { $, escapeHtml, copyToClipboard } from '../tools/dom.js';
import { renderMarkdown } from '../tools/markdown.js';
import { extractFiles, stripCodeBlocks } from '../tools/code-parser.js';
import { buildDiffHtml } from '../tools/diff-engine.js';
import { toast } from '../tools/toast.js';
import { dialogConfirm } from '../components/dialog.js';
import { openModal } from '../components/modal.js';

const STOP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

const PRISM_AVATAR = `
  <div class="msg-avatar" style="background:var(--accent-soft);">
    <svg width="18" height="18" viewBox="0 0 28 28" fill="none">
      <polygon points="14,2 26,23 2,23" stroke="var(--accent)" stroke-width="2.4" fill="none" stroke-linejoin="round"/>
      <line x1="14" y1="2" x2="14" y2="23" stroke="var(--accent-2)" stroke-width="1.8"/>
    </svg>
  </div>`;

let busy = false;
let controller = null;
let sendIconHtml = '';

export const ChatPage = {
  init() {
    const area = $('chatArea');
    if (!area) return;

    area.addEventListener('scroll', () => {
      const btn = $('btnScrollDown');
      if (btn) btn.style.display = this.isNearBottom() ? 'none' : 'flex';
    });

    area.addEventListener('click', async (e) => {
      const b = e.target.closest('.md-copy');
      if (!b) return;
      const code = b.closest('.md-code').querySelector('code').textContent;
      const ok = await copyToClipboard(code);
      toast(ok ? 'Код скопирован' : 'Не удалось скопировать', ok ? 'success' : 'error');
    });

    const down = $('btnScrollDown');
    if (down) down.onclick = () => this.scrollBottom();

    sendIconHtml = $('btnSend')?.innerHTML || '';
  },

  isBusy() { return busy; },

  isNearBottom() {
    const el = $('chatArea');
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  },

  scrollBottom() {
    const el = $('chatArea');
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    const btn = $('btnScrollDown');
    if (btn) btn.style.display = 'none';
  },

  renderWelcome() {
    const area = $('chatArea');
    if (!area) return;
    const presets = Storage.state.presets || new Array();
    const projName = Storage.state.activeProject || 'Мой проект';
    const cardsHtml = presets.map((p, i) => `
      <button type="button" class="starter-card" data-starter="${i}">
        <span class="starter-card-title">${escapeHtml(p.label)}</span>
        <span class="starter-card-icon">✦</span>
      </button>
    `).join('');

    area.innerHTML = `
      <div class="welcome-hero">
        <div class="welcome-heading">
          <div class="welcome-hi">Привет.</div>
          <div class="welcome-sub">Проект: ${escapeHtml(projName)}</div>
        </div>
        ${cardsHtml ? `<div class="starter-grid">${cardsHtml}</div>` : ''}
      </div>
    `;

    area.querySelectorAll('[data-starter]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.starter);
        const input = $('promptInput');
        if (input && presets.at(idx)) {
          input.value = presets.at(idx).text;
          input.dispatchEvent(new Event('input'));
          input.focus();
        }
      };
    });
  },

  renderAll() {
    const chat = ChatStore.active();
    const area = $('chatArea');
    if (!area) return;
    area.innerHTML = '';
    if (!chat.messages || !chat.messages.length) {
      this.renderWelcome();
      return;
    }
    chat.messages.forEach((m) => this.append(m, true));
    this.scrollBottom();
  },

  startLive(title, roleClass = 'developer') {
    const hero = $('chatArea')?.querySelector('.welcome-hero');
    if (hero) hero.remove();

    const stick = this.isNearBottom();
    const card = document.createElement('div');
    card.className = `msg ${roleClass} live`;
    card.innerHTML = `
      ${PRISM_AVATAR}
      <div class="msg-main">
        <div class="msg-header"><span>${escapeHtml(title)}</span><span>печатает…</span></div>
        <div class="msg-body md"><span class="typing"><i></i><i></i><i></i></span></div>
      </div>`;
    $('chatArea').appendChild(card);
    if (stick) this.scrollBottom();

    const body = card.querySelector('.msg-body');
    let pending = '';
    let raf = 0;

    return {
      update(text) {
        pending = text;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const keep = ChatPage.isNearBottom();
          body.innerHTML = renderMarkdown(pending);
          if (keep) ChatPage.scrollBottom();
        });
      },
      remove() {
        if (raf) cancelAnimationFrame(raf);
        card.remove();
      }
    };
  },

  append(msg, silent = false) {
    const hero = $('chatArea')?.querySelector('.welcome-hero');
    if (hero) hero.remove();

    const stick = this.isNearBottom();
    const isUser = msg.roleClass === 'user';
    const card = document.createElement('div');
    card.className = `msg ${msg.roleClass}`;

    const files = isUser ? new Array() : extractFiles(msg.text);
    const cleanText = isUser ? msg.text : stripCodeBlocks(msg.text);

    const bodyHtml = isUser
      ? `<div class="msg-body plain">${escapeHtml(msg.text)}</div>`
      : `<div class="msg-body md">${renderMarkdown(cleanText || (files.length ? 'Сгенерированы файлы:' : msg.text))}</div>`;

    card.innerHTML = `
      ${isUser ? '' : PRISM_AVATAR}
      <div class="msg-main">
        <div class="msg-header"><span>${escapeHtml(msg.title)}</span><span>${msg.time}</span></div>
        ${bodyHtml}
        <div class="msg-actions">
          <button type="button" class="act btn-msg-copy">Копировать</button>
          ${isUser ? '' : '<button type="button" class="act btn-retry">↻ Повторить</button>'}
          <button type="button" class="act btn-msg-del">Удалить</button>
        </div>
      </div>
    `;

    const mainCol = card.querySelector('.msg-main');

    card.querySelector('.btn-msg-copy').onclick = async () => {
      const ok = await copyToClipboard(msg.text);
      toast(ok ? 'Сообщение скопировано' : 'Не удалось скопировать', ok ? 'success' : 'error');
    };

    card.querySelector('.btn-msg-del').onclick = async () => {
      if (!(await dialogConfirm('Удалить это сообщение?', { danger: true, okText: 'Удалить' }))) return;
      ChatStore.removeMessage(msg);
      this.renderAll();
    };

    const retry = card.querySelector('.btn-retry');
    if (retry) {
      retry.onclick = () => {
        if (busy) { toast('Дождитесь окончания генерации'); return; }
        const t = ChatStore.rewindToLastUser();
        if (!t) return;
        this.renderAll();
        this.handleSend(t);
      };
    }

    files.forEach((f) => {
      const lines = f.content.split('\n').length;
      const fBox = document.createElement('div');
      fBox.className = 'file-card';
      fBox.innerHTML = `
        <div class="file-card-head">
          <span>${escapeHtml(f.path)} <small class="text-muted">· ${lines} строк</small></span>
          <div class="row-group">
            <button class="btn btn-sm btn-copy">Копировать</button>
            <button class="btn btn-sm btn-diff">Diff</button>
            <button class="btn btn-sm btn-draft">В проект</button>
            <button class="btn btn-sm btn-success btn-approve">Утвердить</button>
          </div>
        </div>
        <pre>${escapeHtml(f.content)}</pre>
        ${lines > 15 ? '<button type="button" class="file-expand">Показать всё</button>' : ''}
      `;

      const exp = fBox.querySelector('.file-expand');
      if (exp) {
        exp.onclick = () => {
          const open = fBox.classList.toggle('expanded');
          exp.textContent = open ? 'Свернуть' : 'Показать всё';
        };
      }

      fBox.querySelector('.btn-copy').onclick = async () => {
        const ok = await copyToClipboard(f.content);
        toast(ok ? 'Код скопирован' : 'Не удалось скопировать', ok ? 'success' : 'error');
      };

      fBox.querySelector('.btn-diff').onclick = () => {
        const old = ProjectFS.active().files?.[f.path]?.content || ChatStore.active().files?.[f.path]?.content || '';
        $('diffBody').innerHTML = buildDiffHtml(old, f.content);
        openModal('diffModal');
      };

      fBox.querySelector('.btn-draft').onclick = () => {
        const chat = ChatStore.active();
        if (!chat.files) chat.files = {};
        chat.files[f.path] = { content: f.content, selected: true };
        ChatStore.save();
        ProjectFS.saveToProject(f.path, f.content, true);
        if (window.__updateFilesBadge) window.__updateFilesBadge();
        toast(`Сохранено в проект: ${f.path}`, 'success');
      };

      fBox.querySelector('.btn-approve').onclick = () =>
        this.approveFiles(new Array(f), msg.modelTitle || msg.title, f.path);

      mainCol.appendChild(fBox);
    });

    if (files.length > 1) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'btn btn-sm btn-success';
      all.style.marginTop = '8px';
      all.textContent = `Утвердить все (${files.length})`;
      all.onclick = () => this.approveFiles(files, msg.modelTitle || msg.title, `${files.length} файлов`);
      mainCol.appendChild(all);
    }

    $('chatArea').appendChild(card);
    if (!silent && (stick || isUser)) this.scrollBottom();
  },

  async approveFiles(list, modelTitle, label) {
    const chat = ChatStore.active();
    if (!chat.files) chat.files = {};

    list.forEach((f) => {
      chat.files[f.path] = { content: f.content, selected: true };
      ProjectFS.approveToWorkspace(f.path, f.content, modelTitle);
    });
    ChatStore.save();
    if (window.__updateFilesBadge) window.__updateFilesBadge();
    toast(`Утверждено в workspace: ${label}`, 'success');

    if (Storage.state.github?.autoPush && Storage.state.github?.token && Storage.state.github?.repo) {
      try {
        const sha = await pushWorkspaceAtomically(`Auto-push: ${label}`);
        toast(`GitHub Push выполнен [${sha}]`, 'success');
      } catch (e) {
        toast(`Ошибка авто-пуша: ${e.message}`, 'error');
      }
    }
  },

  setBusy(state, text) {
    busy = state;
    const btn = $('btnSend');
    if (!btn) return;
    btn.innerHTML = state ? STOP_ICON : sendIconHtml;
    btn.classList.toggle('stop', state);
    btn.title = state ? 'Остановить генерацию' : 'Отправить';
    if ($('statusBar')) {
      $('statusBar').classList.toggle('busy', state);
      $('statusBar').textContent = text || '';
    }
  },

  async handleSend(override) {
    if (busy) return;
    const fromInput = typeof override !== 'string';
    const text = (fromInput ? $('promptInput').value : override).trim();
    if (!text) return;
    if (fromInput) {
      $('promptInput').value = '';
      $('promptInput').style.height = 'auto';
    }

    const mode = $('modeSelect').value;
    const userMsg = ChatStore.addMessage('user', 'Вы', text);
    this.append(userMsg);
    ChatStore.pushContext(`ПОЛЬЗОВАТЕЛЬ: ${text}`);

    const statusEl = $('statusBar');
    controller = new AbortController();
    const signal = controller.signal;
    let live = null;
    let cur = null;
    this.setBusy(true);

    const run = async (modelId, role, title, roleClass, prefix) => {
      cur = { roleClass, title, prefix };
      live = this.startLive(title, roleClass);
      try {
        return await callAI(modelId, role, ChatStore.active().history, (s) => {
          if (statusEl) statusEl.textContent = s;
        }, {
          onToken: (t) => live.update(t),
          signal
        });
      } finally {
        if (live) live.remove();
        live = null;
      }
    };

    const emit = (c, reply) => {
      if (!c) return;
      this.append(ChatStore.addMessage(c.roleClass, c.title, reply, '', ''));
      ChatStore.pushContext(`${c.prefix}: ${reply}`);
    };

    try {
      if (mode === 'solo') {
        const mId = $('primaryModel').value;
        const model = Storage.state.models.find(m => m.id === mId);
        if (!model) throw new Error('Выберите модель в настройках.');
        if (statusEl) statusEl.textContent = `⏳ ${model.name}...`;
        const reply = await run(mId, 'universal', model.name, 'developer', 'АССИСТЕНТ');
        emit(cur, reply);
      } else if (mode === 'chain') {
        const archId = $('primaryModel').value;
        const devId = $('devModel').value;
        const archModel = Storage.state.models.find(m => m.id === archId);
        const devModel = Storage.state.models.find(m => m.id === devId);
        if (!archModel || !devModel) throw new Error('Выберите две модели для режима «Команда».');

        if (statusEl) statusEl.textContent = `⏳ Архитектор (${archModel.name})...`;
        const archReply = await run(archId, 'architect', `Архитектор: ${archModel.name}`, 'architect', 'АРХИТЕКТОР');
        emit(cur, archReply);

        if (statusEl) statusEl.textContent = `⏳ Разработчик (${devModel.name})...`;
        const devReply = await run(devId, 'developer', `Разработчик: ${devModel.name}`, 'developer', 'РАЗРАБОТЧИК');
        emit(cur, devReply);
      } else if (mode === 'opponents') {
        const m1Id = $('primaryModel').value;
        const m2Id = $('devModel').value;
        const m1 = Storage.state.models.find(m => m.id === m1Id);
        const m2 = Storage.state.models.find(m => m.id === m2Id);
        if (!m1 || !m2) throw new Error('Выберите две модели для режима «Оппоненты».');

        if (statusEl) statusEl.textContent = `⏳ Позиция: ${m1.name}...`;
        const r1 = await run(m1Id, 'universal', `Позиция (${m1.name})`, 'developer', `ОППОНЕНТ 1 (${m1.name})`);
        emit(cur, r1);

        if (statusEl) statusEl.textContent = `⏳ Критика: ${m2.name}...`;
        const r2 = await run(m2Id, 'opponent', `Оппонент (${m2.name})`, 'architect', `ОППОНЕНТ 2 (${m2.name})`);
        emit(cur, r2);
      } else if (mode === 'compare') {
        const models = Storage.state.models;
        if (!models.length) throw new Error('Добавьте модели в настройках.');
        if (statusEl) statusEl.textContent = `⏳ Консилиум (${models.length} моделей)...`;
        const group = 'g' + Date.now();

        await Promise.all(
          models.map(async (m) => {
            try {
              const ans = await callAI(m.id, 'universal', new Array(`ЗАПРОС: ${text}`), null, { signal });
              this.append(ChatStore.addMessage('developer', m.name, ans, m.name, group));
            } catch (e) {
              if (e.name === 'AbortError') return;
              this.append(ChatStore.addMessage('error', m.name, `Ошибка: ${e.message}`, '', group));
            }
          })
        );
      }
      this.setBusy(false, signal.aborted ? 'Остановлено' : '');
    } catch (err) {
      if (err.name === 'AbortError') {
        if (err.partial && err.partial.trim() && cur) emit(cur, err.partial);
        this.setBusy(false, 'Остановлено');
        toast('Генерация остановлена');
      } else {
        this.setBusy(false, '');
        toast(err.message, 'error', 4500);
        this.append(ChatStore.addMessage('error', 'Система', err.message));
      }
    } finally {
      controller = null;
    }
  },

  abort() {
    if (controller) controller.abort();
  }
};

window.__chatPage = ChatPage;

