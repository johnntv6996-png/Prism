// ==========================================
// КОМПОНЕНТ: ДИАЛОГОВОЕ ОКНО (CONFIRM / PROMPT)
// ==========================================

import { escapeHtml } from '/Prism/tools/dom.js';

function build(message, { input = false, value = '', okText = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const el = document.createElement('div');
    el.className = 'modal open';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML = `
      <div class="modal-content" style="max-width:420px;">
        <div class="modal-body">
          <p class="dialog-msg">${escapeHtml(message)}</p>
          ${input ? `<input type="text" class="input dialog-input" value="${escapeHtml(value)}" />` : ''}
          <div class="row-group dialog-actions" style="justify-content:flex-end;margin-top:12px;">
            <button type="button" class="btn btn-sm" data-act="cancel">Отмена</button>
            <button type="button" class="btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(okText)}</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(el);
    const inp = el.querySelector('input');

    const done = (v) => {
      document.removeEventListener('keydown', onKey, true);
      el.remove();
      if (prev && prev.focus) prev.focus();
      resolve(v);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        done(input ? null : false);
      } else if (e.key === 'Enter' && !(e.target.dataset && e.target.dataset.act === 'cancel')) {
        e.preventDefault();
        e.stopPropagation();
        done(input ? inp.value : true);
      }
    };
    document.addEventListener('keydown', onKey, true);

    el.addEventListener('mousedown', (e) => { if (e.target === el) done(input ? null : false); });
    el.querySelector('[data-act="cancel"]').onclick = () => done(input ? null : false);
    el.querySelector('[data-act="ok"]').onclick = () => done(input ? inp.value : true);
    setTimeout(() => (inp || el.querySelector('[data-act="ok"]')).focus(), 30);
    if (inp) inp.select();
  });
}

export const dialogConfirm = (message, opts = {}) => build(message, { okText: 'Да', ...opts });
export const dialogPrompt = (message, value = '', opts = {}) => build(message, { input: true, value, ...opts });