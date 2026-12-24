/**
 * @fileoverview Санитайзер HTML/Markdown по белому списку тегов, экранирование тегов маршрутизации
 * от Prompt Injection и рендер артефактов строго в <iframe sandbox="allow-scripts"> (ТЗ 11).
 * @module security/sanitizer
 */

/**
 * Экранирует базовые HTML-спецсимволы.
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Очищает HTML/Markdown-разметку по строгому белому списку тегов и атрибутов (ТЗ 11, 15).
 * Запрещает <script>, <iframe>, <svg>, on*-обработчики и javascript:/data: ссылки.
 * @param {string} rawHtml
 * @returns {string}
 */
export function sanitizeHtmlWhitelist(rawHtml) {
  let html = String(rawHtml || '');

  // Удаляем опасные парные блоки полностью
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|form|meta|link)[^>]*>[\s\S]*?<\/>/gi, '');
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|form|meta|link)[^>]*\/?>/gi, '');

  // Удаляем inline-обработчики событий (onclick, onerror, onload и т.д.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Блокируем опасные схемы в href/src
  html = html.replace(
    /\s+(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[\s\S]*?/gi,
    ' $1="#blocked"'
  );

  const allowedTags = new Set([
    'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'code', 'pre',
    'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'hr',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'span', 'div'
  ]);

  // Фильтруем теги не из белого списка
  html = html.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    if (!allowedTags.has(tag)) {
      return escapeHtml(full);
    }
    if (full.startsWith('</')) {
      return `</${tag}>`;
    }
    if (tag === 'a') {
      const hrefMatch = attrs.match(/href\s*=\s*(["'])(https?:\/\/[^"']+|#[^"']*)/i);
      const safeHref = hrefMatch ? hrefMatch[2] : '#';
      return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">`;
    }
    if (tag === 'code') {
      const langMatch = attrs.match(/class\s*=\s*(["'])(language-[a-zA-Z0-9_-]+)/i);
      return langMatch ? `<code class="${langMatch[2]}">` : '<code>';
    }
    return `<${tag}>`;
  });

  return html;
}

/**
 * Экранирует управляющие теги маршрутизации (@mention, <memory_write>) во внешних файлах
 * для защиты от непрямого Prompt Injection (ТЗ 11).
 * @param {string} externalText
 * @returns {string}
 */
export function neutralizeExternalPromptInjection(externalText) {
  return String(externalText || '')
    .replace(/<(\/?memory_write[^>]*)>/gi, '&lt;$1&gt;')
    .replace(/(^|[\s([{"'])@([a-zA-Z0-9_-]+)/g, '$1[@]$2');
}

/**
 * Создаёт изолированный <iframe sandbox="allow-scripts"> без allow-same-origin
 * для безопасного предпросмотра сгенерированных агентами HTML/JS/SVG артефактов (ТЗ 11).
 * @param {Document} doc
 * @param {string} artifactHtml
 * @returns {HTMLIFrameElement}
 */
export function createSandboxedPreviewIframe(doc, artifactHtml) {
  const iframe = doc.createElement('iframe');
  // Строго sandbox="allow-scripts" без allow-same-origin (ТЗ 11)
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.style.width = '100%';
  iframe.style.height = '100%';
  iframe.style.border = '0';
  iframe.srcdoc = String(artifactHtml || '');
  return iframe;
}
