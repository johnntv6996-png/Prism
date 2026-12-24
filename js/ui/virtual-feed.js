/**
 * @fileoverview Виртуализированная лента диалога (Windowed Rendering — ТЗ 5, 12, 14)
 * с поддержкой 50 000+ сообщений, санитизацией Markdown и кнопками Rewind / Branch.
 * @module ui/virtual-feed
 */

import { sanitizeMarkdownToHtml, escapeHtml } from '../security/sanitizer.js';

const WINDOW_SIZE = 80;

export function mountVirtualFeed({ container, store, orchestrator, signal }) {
  if (!container) return () => {};

  container.innerHTML = `
    <div class="feed-viewport" id="vf-viewport" role="log" aria-live="polite"></div>
    <button type="button" class="btn-primary" id="vf-scroll-bottom" hidden
      style="position:absolute;bottom:14px;right:20px;z-index:10;box-shadow:var(--shadow-md);">
      ↓ Новые ответы
    </button>
  `;

  const viewport = container.querySelector('#vf-viewport');
  const scrollBtn = container.querySelector('#vf-scroll-bottom');
  let stickToBottom = true;
  let visibleStart = 0;

  viewport.addEventListener(
    'scroll',
    () => {
      const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      stickToBottom = distanceFromBottom < 48;
      if (stickToBottom) {
        scrollBtn.hidden = true;
      }
      if (viewport.scrollTop < 120 && visibleStart > 0) {
        const prevHeight = viewport.scrollHeight;
        visibleStart = Math.max(0, visibleStart - 40);
        renderMessages(false);
        viewport.scrollTop += viewport.scrollHeight - prevHeight;
      }
    },
    { signal }
  );

  scrollBtn.addEventListener(
    'click',
    () => {
      stickToBottom = true;
      scrollBtn.hidden = true;
      const messages = store.get('workspace')?.messages || [];
      visibleStart = Math.max(0, messages.length - WINDOW_SIZE);
      renderMessages(true);
    },
    { signal }
  );

  const renderMessages = (forceScroll = false) => {
    const workspace = store.get('workspace');
    const messages = workspace?.messages || [];

    if (messages.length === 0) {
      viewport.innerHTML = `
        <div style="text-align:center;padding:48px 16px;color:var(--text-secondary);">
          <h3>Рабочая комната «${escapeHtml(workspace?.name || 'PRISM')}» готова</h3>
          <p>Отправьте сообщение внизу экрана или используйте <code>@all</code> / <code>@id</code> для вызова агентов.</p>
        </div>
      `;
      return;
    }

    if (stickToBottom || forceScroll) {
      visibleStart = Math.max(0, messages.length - WINDOW_SIZE);
    }

    const slice = messages.slice(visibleStart);
    const fragment = document.createDocumentFragment();

    if (visibleStart > 0) {
      const topNotice = document.createElement('div');
      topNotice.style.cssText = 'text-align:center;font-size:12px;color:var(--text-muted);padding:8px;';
      topNotice.textContent = `Показаны сообщения ${visibleStart + 1}–${messages.length} из ${messages.length} (прокрутите вверх для истории)`;
      fragment.appendChild(topNotice);
    }

    for (const msg of slice) {
      const card = document.createElement('article');
      card.className = 'message-card';
      card.dataset.messageId = msg.id;
      card.dataset.role = msg.senderType || msg.senderId || 'agent';

      const isStreaming = Boolean(msg.streaming ?? msg.isStreaming);
      const rawText = msg.text ?? msg.content ?? '';
      const timeVal = msg.createdAt ?? msg.timestamp ?? Date.now();
      const timeStr = new Date(timeVal).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      const header = document.createElement('div');
      header.className = 'message-header';
      header.innerHTML = `
        <span>
          <strong>${escapeHtml(msg.senderName || msg.senderId || 'Узел')}</strong>
          ${msg.bus && msg.bus !== 'public' ? `<span class="status-badge" style="margin-left:6px;">${escapeHtml(msg.bus)}</span>` : ''}
          ${isStreaming ? '<span class="status-badge" data-status="Streaming" style="margin-left:6px;"><span class="status-dot"></span>Streaming</span>' : ''}
        </span>
        <span style="display:inline-flex;align-items:center;gap:6px;">
          <span>${timeStr}</span>
          <button type="button" class="btn-icon" data-action="rewind" title="Откат ветки до этого сообщения (Rewind)" style="height:22px;padding:0 6px;">↩ Rewind</button>
          <button type="button" class="btn-icon" data-action="branch" title="Ответвить новую комнату (Branch)" style="height:22px;padding:0 6px;">⑂ Branch</button>
        </span>
      `;

      header.querySelector('[data-action="rewind"]').addEventListener('click', () => {
        orchestrator.rewindToMessage(msg.id);
      });
      header.querySelector('[data-action="branch"]').addEventListener('click', () => {
        orchestrator.branchFromMessage(msg.id);
      });

      const body = document.createElement('div');
      body.className = 'message-body';
      body.innerHTML = sanitizeMarkdownToHtml(rawText) || (isStreaming ? '<em>Генерация ответа...</em>' : '');

      card.append(header, body);
      fragment.appendChild(card);
    }

    viewport.innerHTML = '';
    viewport.appendChild(fragment);

    if (stickToBottom || forceScroll) {
      viewport.scrollTop = viewport.scrollHeight;
    } else {
      scrollBtn.hidden = false;
    }
  };

  renderMessages(true);
  const unsub = store.watch('workspace', () => renderMessages(false));

  const cleanup = () => unsub();
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}
