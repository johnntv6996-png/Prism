// ==========================================
// КОМПОНЕНТ: СЕЛЕКТ
// ==========================================

export function createSelect({ options = [], value = '', onChange = null, attrs = {} } = {}) {
  const sel = document.createElement('select');
  sel.className = 'select';

  sel.innerHTML = options
    .map((opt) => `<option value="${opt.value}" ${opt.value === value ? 'selected' : ''}>${opt.label}</option>`)
    .join('');

  Object.entries(attrs).forEach(([k, v]) => sel.setAttribute(k, v));
  if (onChange) sel.addEventListener('change', (e) => onChange(e.target.value));

  return sel;
}