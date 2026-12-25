/**
 * @fileoverview Умная строка ввода с автодополнением (@, /, #), вставкой файлов (Ctrl+V) и Dry-Run (ТЗ 9, 12).
 * @module ui/smart-input
 */

import { escapeHtml, escapeExternalControlTags } from '../security/sanitizer.js';

export function mountSmartInput({ container, store, orchestrator, assetPool, signal }) {
  if (!container) return () => {};

  container.innerHTML = `
    <div class="smart-input-box">
      <div class="autocomplete-popover" id="si-autocomplete" hidden></div>
      <div id="si-attachments" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
      <textarea class="smart-textarea" id="si-textarea" rows="2"
        placeholder="Сообщение... (@агент, @all, #файл, Ctrl+V для вставки скриншота)"></textarea>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:6px;align-items:center;">
          <label class="btn-secondary" style="cursor:pointer;">
            📎 Файл
            <input type="file" id="si-file-input" multiple hidden />
          </label>
          <button type="button" class="btn-secondary pro-only" id="si-dry-run" title="Холостой прогон без расхода токенов">Dry-Run</button>
        </div>
        <button type="button" class="btn-primary" id="si-send">Отправить ↵</button>
      </div>
    </div>
  `;

  const textarea = container.querySelector('#si-textarea');
  const acBox = container.querySelector('#si-autocomplete');
  const attBox = container.querySelector('#si-attachments');
  const fileInput = container.querySelector('#si-file-input');
  const btnDryRun = container.querySelector('#si-dry-run');
  const btnSend = container.querySelector('#si-send');

  let pendingAttachments = [];

  const renderAttachments = () => {
    attBox.innerHTML = pendingAttachments
      .map(
        (att, idx) => `
        <span class="status-badge">
          📄 ${escapeHtml(att.name)}
          <button type="button" data-rm-att="${idx}" style="border:0;background:none;color:inherit;cursor:pointer;">✕</button>
        </span>
      `
      )
      .join('');
    attBox.querySelectorAll('[data-rm-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingAttachments.splice(Number(btn.dataset.rmAtt), 1);
        renderAttachments();
      });
    });
  };

  const handleFiles = async (fileList) => {
    const workspace = store.get('workspace');
    for (const file of Array.from(fileList || [])) {
      const isText = file.type.startsWith('text/') || /\.(txt|md|json|js|ts|py|csv|html|css|xml|yml|yaml)$/i.test(file.name);
      let rawText = null;
      if (isText) {
        const content = await file.text();
        rawText = escapeExternalControlTags(content.slice(0, 16000));
      }
      const stored = assetPool
        ? await assetPool.putAsset({ name: file.name, mimeType: file.type || 'application/octet-stream', data: await file.arrayBuffer(), textContent: rawText })
        : { sha256: `local-${Date.now()}`, name: file.name, mimeType: file.type || 'text/plain', size: file.size, textContent: rawText };

      const attRecord = {
        ...stored,
        textContent: rawText,
        textExtract: rawText
      };
      pendingAttachments.push(attRecord);
      if (workspace) {
        workspace.assets = [...(workspace.assets || []), attRecord];
      }
    }
    renderAttachments();
  };

  fileInput.addEventListener('change', (e) => handleFiles(e.target.files), { signal });
  textarea.addEventListener(
    'paste',
    (e) => {
      if (e.clipboardData?.files?.length) {
        handleFiles(e.clipboardData.files);
      }
    },
    { signal }
  );

  const updateAutocomplete = () => {
    const val = textarea.value;
    const cursor = textarea.selectionStart;
    const before = val.slice(0, cursor);
    const match = before.match(/(?:^|\s)([@#])([a-zA-Z0-9_-]*)$/);
    if (!match) {
      acBox.hidden = true;
      return;
    }
    const trigger = match[1];
    const query = match[2].toLowerCase();
    const ws = store.get('workspace') || {};
    let items = [];
    if (trigger === '@') {
      items = [
        { insert: '@all ', label: '@all — Все агенты комнаты' },
        ...(ws.agents || []).map((a) => ({ insert: `@${a.id} `, label: `@${a.id} (${a.name})` }))
      ];
    } else if (trigger === '#') {
      items = (ws.assets || []).map((f) => ({ insert: `#${f.name} `, label: `#${f.name}` }));
    }
    const filtered = items.filter((it) => it.label.toLowerCase().includes(query));
    if (filtered.length === 0) {
      acBox.hidden = true;
      return;
    }
    acBox.innerHTML = filtered
      .map((it) => `<div class="autocomplete-item" data-insert="${escapeHtml(it.insert)}">${escapeHtml(it.label)}</div>`)
      .join('');
    acBox.hidden = false;
    acBox.querySelectorAll('.autocomplete-item').forEach((row) => {
      row.addEventListener('click', () => {
        const replaced = before.replace(/([@#])[a-zA-Z0-9_-]*$/, row.dataset.insert);
        textarea.value = replaced + val.slice(cursor);
        acBox.hidden = true;
        textarea.focus();
      });
    });
  };

  textarea.addEventListener('input', updateAutocomplete, { signal });

  const submit = async (dryRun = false) => {
    const text = textarea.value.trim();
    if (!text && pendingAttachments.length === 0) return;
    const attachments = [...pendingAttachments];
    if (!dryRun) {
      textarea.value = '';
      pendingAttachments = [];
      renderAttachments();
      acBox.hidden = true;
    }
    await orchestrator.submitUserMessage({ text, content: text, attachments, dryRun });
  };

  btnSend.addEventListener('click', () => submit(false), { signal });
  btnDryRun.addEventListener('click', () => submit(true), { signal });
  textarea.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submit(false);
      }
    },
    { signal }
  );

  const cleanup = () => {};
  signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export class SmartInputComponent {
  constructor(ctx) { this._ctx = ctx; }
  mount(container) { this._unmount = mountSmartInput({ ...this._ctx, container }); return this._unmount; }
  unmount() { this._unmount?.(); }
}
