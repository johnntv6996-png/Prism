// ==========================================
// УВЕДОМЛЕНИЯ (TOAST)
// ==========================================

let host = null;

/**
 * Показывает всплывающее уведомление.
 * @param {string} text - Текст уведомления
 * @param {string} type - Тип: 'info' | 'success' | 'error'
 * @param {number} ms - Длительность в миллисекундах (по умолчанию 2800)
 */
export function toast(text, type = 'info', ms = 2800) {
  // Создаём контейнер, если его нет
  if (!host) {
    host = document.getElementById('toastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toastHost';
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
  }

  // Создаём уведомление
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = text;
  host.appendChild(el);

  // Удаляем через ms миллисекунд
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 260);
  }, ms);
}