// ==========================================
// КОМПОНЕНТ: МОДАЛЬНОЕ ОКНО
// ==========================================

export function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('open');
}

export function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    if (modal.dataset.dynamicModal) modal.remove();
    else modal.classList.remove('open');
  }
}

export function bindModalClose() {
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.onclick = () => {
      const modal = btn.closest('.modal');
      if (modal) modal.classList.remove('open');
    };
  });

  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('mousedown', (e) => {
      if (e.target === m) m.classList.remove('open');
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modals = document.querySelectorAll('.modal.open');
      const top = modals[modals.length - 1];
      if (top) {
        if (top.dataset.dynamicModal) top.remove();
        else top.classList.remove('open');
      }
    }
  });
}
