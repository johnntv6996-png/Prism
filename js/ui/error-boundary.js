/**
 * @fileoverview Изоляция сбоев UI-панелей (Error Boundary — ТЗ 3, 13).
 * Ошибка внутри любой UI-панели локализуется внутри её контейнера и не нарушает работу
 * ленты сообщений и кнопки «Стоп».
 * @module ui/error-boundary
 */

import { escapeHtml } from '../security/sanitizer.js';

/**
 * Безопасно монтирует UI-компонент или панель внутрь контейнера.
 * @param {{
 *   container: HTMLElement,
 *   moduleId: string,
 *   renderFn: (container: HTMLElement) => void | Promise<void>,
 *   onRetry?: () => void
 * }} options
 */
export async function mountWithErrorBoundary(options) {
  const { container, moduleId, renderFn, onRetry } = options;
  if (!container) return;

  try {
    await renderFn(container);
  } catch (err) {
    console.error(`[PRISM ErrorBoundary] Сбой в модуле "${moduleId}":`, err);
    container.innerHTML = `
      <div class="error-boundary-box" role="alert">
        <strong>Сбой панели (${escapeHtml(moduleId)})</strong>
        <p style="margin: 6px 0; font-size: 12px;">
          ${escapeHtml(err?.message || 'Неизвестная ошибка рендеринга')}
        </p>
        <p style="margin: 0 0 8px 0; font-size: 11px; color: var(--text-secondary);">
          Ошибка изолирована: лента сообщений и кнопка «Стоп» продолжают работать штатно.
        </p>
        <button type="button" class="btn-secondary" data-eb-retry>Перезапустить панель</button>
      </div>
    `;
    const retryBtn = container.querySelector('[data-eb-retry]');
    if (retryBtn && typeof onRetry === 'function') {
      retryBtn.addEventListener('click', () => onRetry(), { once: true });
    }
  }
}
