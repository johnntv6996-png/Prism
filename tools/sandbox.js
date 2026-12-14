// ==========================================
// ПЕСОЧНИЦА (ПРЕДПРОСМОТР HTML)
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ProjectFS } from '/Prism/core/project-fs.js';

export function buildSandboxHtml(source = 'projects') {
  const pName = Storage.state.activeProject;
  const rawFiles = source === 'workspace'
    ? (Storage.state.workspace[pName] || {})
    : Object.fromEntries(Object.entries(ProjectFS.active().files).map(([k, v]) => [k, v.content]));

  let html = rawFiles['index.html'] || '<h2>Файл index.html не найден в выбранной папке</h2>';

  const catcher = `<script>
    window.onerror = function(m, u, l) {
      window.parent.postMessage({type:'PREVIEW_ERROR', error: m + ' (стр. ' + l + ')'}, '*');
    };
    window.addEventListener('unhandledrejection', function(e) {
      window.parent.postMessage({type:'PREVIEW_ERROR', error: 'Promise: ' + (e.reason && e.reason.message || e.reason)}, '*');
    });
  <\/script>`;

  if (html.includes('<head>')) {
    html = html.replace('<head>', `<head>\n${catcher}`);
  } else {
    html = catcher + html;
  }

  html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (tag, href) => {
    const clean = href.replace(/^\.?\//, '').split('?')[0];
    return rawFiles[clean] ? `<style>\n${rawFiles[clean]}\n</style>` : tag;
  });

  html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*><\/script>/gi, (tag, src) => {
    const clean = src.replace(/^\.?\//, '').split('?')[0];
    return rawFiles[clean] ? `<script type="module">\n${rawFiles[clean]}\n<\/script>` : tag;
  });

  return html;
} 
