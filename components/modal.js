// ==========================================
// КОМПОНЕНТ: МОДАЛЬНОЕ ОКНО
// ==========================================

export function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('open');
}

export function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('open');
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
      const open = document.querySelector('.modal.open');
      if (open) open.classList.remove('open');
    }
  });
}