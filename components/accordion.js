// ==========================================
// КОМПОНЕНТ: АККОРДЕОН
// ==========================================

export function createAccordion({ title = '', content = '', open = false } = {}) {
  const block = document.createElement('details');
  block.className = 'acc-block';
  if (open) block.open = true;

  block.innerHTML = `
    <summary class="acc-head">${title}</summary>
    <div class="acc-body">${content}</div>
  `;

  return block;
}