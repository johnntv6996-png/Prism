// ==========================================
// КОМПОНЕНТ: КНОПКА
// ==========================================

import { getIcon } from '/Prism/tools/icons.js';

export function createButton({ text = '', icon = '', variant = 'default', size = '', onClick = null, attrs = {} } = {}) {
  const btn = document.createElement('button');
  btn.className = 'btn';
  if (variant) btn.classList.add(`btn-${variant}`);
  if (size) btn.classList.add(`btn-${size}`);

  let inner = '';
  if (icon) inner += `<span style="display:inline-flex;width:16px;height:16px;">${getIcon(icon)}</span>`;
  if (text) inner += `<span>${text}</span>`;
  btn.innerHTML = inner;

  Object.entries(attrs).forEach(([k, v]) => btn.setAttribute(k, v));
  if (onClick) btn.addEventListener('click', onClick);

  return btn;
}

export function createIconButton({ icon = 'x', title = '', onClick = null, attrs = {} } = {}) {
  const btn = document.createElement('button');
  btn.className = 'btn-icon';
  btn.innerHTML = getIcon(icon);
  if (title) btn.title = title;

  Object.entries(attrs).forEach(([k, v]) => btn.setAttribute(k, v));
  if (onClick) btn.addEventListener('click', onClick);

  return btn;
}