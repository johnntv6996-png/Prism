// ==========================================
// КОМПОНЕНТ: TEXTAREA
// ==========================================

export function createTextarea({ value = '', placeholder = '', rows = 3, onChange = null, attrs = {} } = {}) {
  const ta = document.createElement('textarea');
  ta.className = 'textarea';
  ta.value = value;
  ta.rows = rows;
  if (placeholder) ta.placeholder = placeholder;

  Object.entries(attrs).forEach(([k, v]) => ta.setAttribute(k, v));
  if (onChange) ta.addEventListener('input', (e) => onChange(e.target.value));

  return ta;
}