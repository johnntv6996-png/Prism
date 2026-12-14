// ==========================================
// КОМПОНЕНТ: КАРТОЧКА
// ==========================================

export function createCard({ title = '', subtitle = '', active = false, actions = [], onClick = null } = {}) {
  const card = document.createElement('div');
  card.className = `card ${active ? 'card-active' : ''}`;

  const row = document.createElement('div');
  row.className = 'card-row';

  const info = document.createElement('div');
  info.className = 'card-info';
  info.innerHTML = `<div class="card-title">${title}</div>` + (subtitle ? `<div class="card-sub">${subtitle}</div>` : '');

  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'card-actions';
  actions.forEach((a) => actionsWrap.appendChild(a));

  row.appendChild(info);
  row.appendChild(actionsWrap);
  card.appendChild(row);

  if (onClick) card.addEventListener('click', onClick);

  return card;
} 
