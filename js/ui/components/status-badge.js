/**
 * @fileoverview Переиспользуемый UI-компонент индикатора состояния узла, ядра или транспорта (ТЗ 4, 12).
 * @module ui/components/status-badge
 */

import { escapeHtml } from '../../security/sanitizer.js';

/**
 * Рендерит HTML-строку бейджа состояния машины состояний.
 * @param {{ status: string, label?: string, pulse?: boolean }} props
 * @returns {string}
 */
export function renderStatusBadge(props) {
  const status = String(props?.status || 'Idle');
  const label = props?.label !== undefined ? String(props.label) : status;
  const pulse = props?.pulse !== false && ['Running', 'Streaming', 'Stepping', 'Retrying'].includes(status);

  return `
    <span class="status-badge" data-status="${escapeHtml(status)}" title="Состояние: ${escapeHtml(status)}">
      <span class="status-dot" style="${pulse ? 'animation: prism-pulse 1.2s infinite;' : ''}"></span>
      <span>${escapeHtml(label)}</span>
    </span>
  `;
}
