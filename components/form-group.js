// ==========================================
// КОМПОНЕНТ: ГРУППА ПОЛЕЙ
// ==========================================

export function createFormGroup({ label = '', input = null, hint = '', error = '' } = {}) {
  const group = document.createElement('div');
  group.className = 'form-group';

  if (label) {
    const lbl = document.createElement('label');
    lbl.className = 'form-label';
    lbl.textContent = label;
    group.appendChild(lbl);
  }

  if (input) group.appendChild(input);

  if (hint) {
    const h = document.createElement('div');
    h.className = 'form-hint';
    h.textContent = hint;
    group.appendChild(h);
  }

  if (error) {
    const e = document.createElement('div');
    e.className = 'form-error';
    e.textContent = error;
    group.appendChild(e);
  }

  return group;
} 
