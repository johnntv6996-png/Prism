// ==========================================
// УТИЛИТЫ ДЛЯ РАБОТЫ С DOM
// ==========================================

/**
 * Быстрый поиск элемента по ID.
 * Возвращает пустой объект, если элемента нет (чтобы не было ошибок).
 */
export const $ = (id) => document.getElementById(id) || {};

/**
 * Экранирование HTML-символов (защита от XSS).
 */
export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Создание элемента с классами и атрибутами.
 * Пример: createEl('div', 'my-class', { id: 'foo' }, 'текст')
 */
export function createEl(tag, className = '', attrs = {}, text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === 'dataset') {
      Object.entries(v).forEach(([dk, dv]) => (el.dataset[dk] = dv));
    } else {
      el.setAttribute(k, v);
    }
  });
  if (text) el.textContent = text;
  return el;
}

/**
 * Удаление всех дочерних элементов.
 */
export function clearEl(el) {
  if (el) el.innerHTML = '';
}

/**
 * Дебаунс (задержка выполнения функции).
 */
export function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/**
 * Копирование текста в буфер обмена.
 */
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
} 
