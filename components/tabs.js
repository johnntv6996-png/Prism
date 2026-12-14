// ==========================================
// КОМПОНЕНТ: ТАБЫ
// ==========================================

export function createTabs({ tabs = [], active = 0, onChange = null } = {}) {
  const container = document.createElement('div');
  container.className = 'tabs';

  tabs.forEach((label, i) => {
    const btn = document.createElement('button');
    btn.className = `tab ${i === active ? 'active' : ''}`;
    btn.textContent = label;
    btn.dataset.tab = i;
    btn.onclick = () => {
      container.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      if (onChange) onChange(i);
    };
    container.appendChild(btn);
  });

  return container;
}