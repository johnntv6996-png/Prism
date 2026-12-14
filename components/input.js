// ==========================================
// КОМПОНЕНТ: ИНПУТ
// ==========================================

export function createInput({ type = 'text', value = '', placeholder = '', onChange = null, attrs = {} } = {}) {
  const input = document.createElement('input');
  input.className = 'input';
  input.type = type;
  input.value = value;
  if (placeholder) input.placeholder = placeholder;

  Object.entries(attrs).forEach(([k, v]) => input.setAttribute(k, v));
  if (onChange) input.addEventListener('input', (e) => onChange(e.target.value));

  return input;
} 
