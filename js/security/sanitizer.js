/**
 * @fileoverview HTML-санитайзер, рендер Markdown, защита от Prompt Injection и iframe sandbox (ТЗ 11, 15).
 * @module security/sanitizer
 */

const ALLOWED_TAGS = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'CODE', 'PRE',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'HR', 'SPAN', 'DIV', 'A'
]);

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHtmlWhitelist(dirtyHtml) {
  const input = String(dirtyHtml ?? '');
  if (typeof DOMParser === 'undefined') {
    return input
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript\s*:/gi, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${input}</div>`, 'text/html');
  const root = doc.body.firstElementChild;

  const sanitizeNode = (node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === 1) {
        const tag = child.tagName.toUpperCase();
        if (!ALLOWED_TAGS.has(tag)) {
          const textFallback = doc.createTextNode(child.outerHTML || child.textContent || '');
          node.replaceChild(textFallback, child);
          continue;
        }
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim();
          if (name.startsWith('on') || name === 'style' || name === 'srcdoc') {
            child.removeAttribute(attr.name);
            continue;
          }
          if (tag === 'A' && name === 'href') {
            if (!/^(https?:|mailto:|#)/i.test(val)) {
              child.removeAttribute('href');
            } else {
              child.setAttribute('target', '_blank');
              child.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (name !== 'class') {
            child.removeAttribute(attr.name);
          }
        }
        sanitizeNode(child);
      }
    }
  };

  sanitizeNode(root);
  return root.innerHTML;
}

/**
 * Преобразует безопасный Markdown в HTML и очищает результат по белому списку тегов (ТЗ 11).
 */
export function sanitizeMarkdownToHtml(markdownText) {
  let html = String(markdownText ?? '');
  // Блоки кода ```...```
  html = html.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  });
  // Инлайн-код `...`
  html = html.replace(/`([^`\n]+)`/g, (_, code) => `<code>${escapeHtml(code)}</code>`);
  // Жирный текст **...**
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  // Курсив *...*
  html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  // Ссылки [текст](https://...)
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');

  return sanitizeHtmlWhitelist(html);
}

/**
 * Экранирует управляющие теги маршрутизации (@mention, <memory_write>) во внешних файлах (ТЗ 11).
 */
export function escapeExternalControlTags(externalText) {
  return String(externalText ?? '')
    .replace(/(^|[\s(>])@([a-zA-Z0-9_-]+)/g, '$1[@]$2')
    .replace(/<\s*(\/?)\s*memory_write\b([^>]*)>/gi, '&lt;$1memory_write$2&gt;');
}

export const neutralizeExternalPromptInjection = escapeExternalControlTags;

export function createSandboxedPreviewIframe(codeContent, kind = 'html') {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.style.width = '100%';
  iframe.style.height = '260px';
  iframe.style.border = '1px solid var(--border-strong)';
  iframe.style.borderRadius = 'var(--radius-sm)';
  iframe.style.background = '#ffffff';

  const wrappedHtml =
    kind === 'svg'
      ? `<!doctype html><html><body style="margin:0;display:flex;justify-content:center;align-items:center;">${codeContent}</body></html>`
      : String(codeContent ?? '');

  const blob = new Blob([wrappedHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  iframe.src = url;
  iframe.dataset.blobUrl = url;

  return iframe;
}
