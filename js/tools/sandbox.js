import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';

export function buildSandboxHtml(source = 'projects') {
  const pName = Storage.state.activeProject;
  const rawFiles = source === 'workspace'
    ? (Storage.state.workspace[pName] || {})
    : Object.fromEntries(Object.entries(ProjectFS.active().files).map(([k, v]) => [k, v.content]));

  let html = rawFiles['index.html'] || '<h2>Файл index.html не найден в выбранной папке</h2>';
  const catcher = `<script>window.onerror=function(m,u,l){window.parent.postMessage({type:'PREVIEW_ERROR',error:m+' (стр. '+l+')'},'*');};<\/script>`;

  html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (tag, href) => {
    const clean = href.replace(/^\.?\//, '');
    return rawFiles[clean] ? `<style>\n${rawFiles[clean]}\n</style>` : tag;
  });

  html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*><\/script>/gi, (tag, src) => {
    const clean = src.replace(/^\.?\//, '');
    return rawFiles[clean] ? `<script type="module">\n${rawFiles[clean]}\n<\/script>` : tag;
  });

  return catcher + html;
}
