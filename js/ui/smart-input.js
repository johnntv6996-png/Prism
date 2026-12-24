/**
 * @fileoverview Умная строка ввода (Smart Input — ТЗ 4, 9, 12).
 * Автодополнение по @ (агенты), / (команды) и # (файлы/сниппеты),
 * вставка скриншотов из буфера обмена (Ctrl+V), кнопка Dry-Run и выбор целевого агента в Simple Mode.
 * @module ui/ui/smart-input
 */

import { escapeHtml } from '../security/sanitizer.js';

export class SmartInputComponent {
  /**
   * @param {{
   *   store: import('../core/state-store.js').StateStore,
   *   orchestrator: import('../engine/orchestrator.js').PrismOrchestrator,
   *   commands: import('../core/command-registry.js').CommandRegistry,
   *   assetPool?: import('../storage/asset-pool.js').AssetPoolManager
   * }} deps
   */
  constructor(deps) {
    this._store = deps.store;
    this._orchestrator = deps.orchestrator;
    this._commands = deps.commands;
    this._assetPool = deps.assetPool || null;
    this._pendingAttachments = [];
  }

  /**
   * @param {HTMLElement} container
   * @param {AbortSignal} signal
   */
  mount(container, signal) {
    container.innerHTML = `
      <div id="smart-autocomplete" class="panel-section" hidden style="padding:6px 10px;background:var(--bg-surface-2);border-radius:var(--radius-sm);margin-bottom:6px;display:flex;gap:6px;flex-wrap:wrap;"></div>
      <div id="smart-attachments-bar" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;"></div>
      <div style="display:flex;gap:8px;align-items:flex-end;">
        <div style="display:flex;flex-direction:column;gap:4px;">
          <select id="smart-target-agent" aria-label="Выбор получателя" style="width:140px;font-size:12px;">
            <option value="@auto">Авто (Маршрутизатор)</option>
            <option value="@all">@all (Все агенты)</option>
          </select>
          <label class="btn-secondary" style="text-align:center;cursor:pointer;font-size:11px;padding:4px 6px;">
            + Файл
            <input type="file" id="smart-file-input" multiple hidden />
          </label>
        </div>

        <textarea
          id="smart-prompt-textarea"
          rows="2"
          placeholder="Введите сообщение (@агент, /команда, #файл или Ctrl+V для скриншота)..."
          style="flex:1;resize:vertical;min-height:46px;"
        ></textarea>

        <div style="display:flex;flex-direction:column;gap:4px;">
          <button type="button" class="btn-primary" id="smart-send-btn">Отправить</button>
          <button type="button" class="btn-secondary pro-only" id="smart-dryrun-btn" title="Холостой прогон без траты токенов (ТЗ 4)">Dry-Run</button>
        </div>
      </div>
    `;

    const textarea = container.querySelector('#smart-prompt-textarea');
    const targetSelect = container.querySelector('#smart-target-agent');
    const autocompleteBox = container.querySelector('#smart-autocomplete');
    const attachmentsBar = container.querySelector('#smart-attachments-bar');
    const fileInput = container.querySelector('#smart-file-input');

    const syncAgentSelect = () => {
      const agents = this._store.get('workspace.agents') || [];
      const currentVal = targetSelect.value;
      targetSelect.innerHTML = `
        <option value="@auto">Авто (Маршрутизатор)</option>
        <option value="@all">@all (Все агенты)</option>
        ${agents
          .map((a) => `<option value="@${escapeHtml(a.id)}">@${escapeHtml(a.id)} (${escapeHtml(a.name)})</option>`)
          .join('')}
      `;
      if ([...targetSelect.options].some((o) => o.value === currentVal)) {
        targetSelect.value = currentVal;
      }
    };

    const renderAttachments = () => {
      attachmentsBar.innerHTML = this._pendingAttachments
        .map(
          (att, idx) => `
          <span class="status-badge">
            <span>${escapeHtml(att.name)}</span>
            <button type="button" class="btn-icon" data-remove-att="${idx}" style="padding:0 4px;">✕</button>
          </span>
        `
        )
        .join('');
    };

    const handleFiles = async (files) => {
      for (const file of files) {
        const buffer = await file.arrayBuffer();
        let meta = {
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          kind: file.type.startsWith('image/') ? 'image' : 'document',
          textExtract: ''
        };
        if (file.type.startsWith('text/') || /\.(md|txt|json|csv|js|ts|py|html|css)$/i.test(file.name)) {
          meta.textExtract = new TextDecoder().decode(buffer).slice(0, 12000);
        }
        if (this._assetPool) {
          const stored = await this._assetPool.storeAsset({
            name: meta.name,
            mimeType: meta.mimeType,
            data: buffer,
            kind: meta.kind,
            textExtract: meta.textExtract
          });
          meta = { ...meta, ...stored };
          const currentAssets = this._store.get('workspace.assets') || [];
          if (!currentAssets.some((a) => a.sha256 === stored.sha256)) {
            this._store.set('workspace.assets', [...currentAssets, stored]);
          }
        }
        this._pendingAttachments.push(meta);
      }
      renderAttachments();
    };

    const submit = async (dryRun = false) => {
      let text = textarea.value.trim();
      if (!text && this._pendingAttachments.length === 0) return;

      if (text.startsWith('/')) {
        const cmdId = text.slice(1).split(/\s+/)[0];
        const found = this._commands.list().find((c) => c.id.endsWith(cmdId));
        if (found) {
          textarea.value = '';
          await this._commands.execute(found.id);
          return;
        }
      }

      const prefix = targetSelect.value;
      if (prefix !== '@auto' && !text.includes(prefix)) {
        text = `${prefix} ${text}`.trim();
      }

      const attachments = [...this._pendingAttachments];
      this._pendingAttachments = [];
      textarea.value = '';
      autocompleteBox.hidden = true;
      renderAttachments();

      await this._orchestrator.submitUserMessage({
        content: text,
        attachments,
        dryRun
      });
    };

    textarea.addEventListener(
      'input',
      () => {
        const val = textarea.value;
        const lastToken = val.split(/\s/).pop() || '';
        if (lastToken.startsWith('@')) {
          const q = lastToken.slice(1).toLowerCase();
          const agents = (this._store.get('workspace.agents') || []).filter(
            (a) => a.id.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
          );
          if (agents.length > 0) {
            autocompleteBox.hidden = false;
            autocompleteBox.innerHTML = agents
              .map(
                (a) =>
                  `<button type="button" class="btn-secondary" data-insert="@${escapeHtml(a.id)} ">@${escapeHtml(a.id)}</button>`
              )
              .join('');
            return;
          }
        } else if (lastToken.startsWith('/')) {
          const q = lastToken.slice(1).toLowerCase();
          const cmds = this._commands.list().filter((c) => c.id.toLowerCase().includes(q));
          if (cmds.length > 0) {
            autocompleteBox.hidden = false;
            autocompleteBox.innerHTML = cmds
              .slice(0, 6)
              .map(
                (c) =>
                  `<button type="button" class="btn-secondary" data-exec="${escapeHtml(c.id)}">/${escapeHtml(c.title)}</button>`
              )
              .join('');
            return;
          }
        } else if (lastToken.startsWith('#')) {
          const assets = this._store.get('workspace.assets') || [];
          if (assets.length > 0) {
            autocompleteBox.hidden = false;
            autocompleteBox.innerHTML = assets
              .map(
                (f) =>
                  `<button type="button" class="btn-secondary" data-insert="#${escapeHtml(f.name)} ">#${escapeHtml(f.name)}</button>`
              )
              .join('');
            return;
          }
        }
        autocompleteBox.hidden = true;
      },
      { signal }
    );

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

    textarea.addEventListener(
      'paste',
      async (e) => {
        const items = e.clipboardData?.items || [];
        const files = [];
        for (const item of items) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
        if (files.length > 0) {
          await handleFiles(files);
        }
      },
      { signal }
    );

    autocompleteBox.addEventListener(
      'click',
      async (e) => {
        const ins = e.target.closest('[data-insert]')?.getAttribute('data-insert');
        const exec = e.target.closest('[data-exec]')?.getAttribute('data-exec');
        if (ins) {
          const parts = textarea.value.split(/\s/);
          parts[parts.length - 1] = ins;
          textarea.value = parts.join(' ');
          autocompleteBox.hidden = true;
          textarea.focus();
        } else if (exec) {
          textarea.value = '';
          autocompleteBox.hidden = true;
          await this._commands.execute(exec);
        }
      },
      { signal }
    );

    attachmentsBar.addEventListener(
      'click',
      (e) => {
        const idx = e.target.closest('[data-remove-att]')?.getAttribute('data-remove-att');
        if (idx !== null && idx !== undefined) {
          this._pendingAttachments.splice(Number(idx), 1);
          renderAttachments();
        }
      },
      { signal }
    );

    fileInput.addEventListener(
      'change',
      async () => {
        if (fileInput.files?.length) {
          await handleFiles(Array.from(fileInput.files));
          fileInput.value = '';
        }
      },
      { signal }
    );

    container.querySelector('#smart-send-btn')?.addEventListener('click', () => submit(false), { signal });
    container.querySelector('#smart-dryrun-btn')?.addEventListener('click', () => submit(true), { signal });

    this._store.watch('workspace.agents', syncAgentSelect, { signal });
    syncAgentSelect();
  }
}
