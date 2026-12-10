import { escapeHtml } from '../ui/dom.js';

export function buildDiffHtml(oldText, newText) {
  const oldLines = (oldText || '').split('\n');
  const newLines = (newText || '').split('\n');
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const out = [];

  oldLines.forEach((line) => {
    if (!newSet.has(line) && line.trim()) {
      out.push(`<span class="diff-del">- ${escapeHtml(line)}</span>`);
    }
  });
  newLines.forEach((line) => {
    if (!oldSet.has(line) && line.trim()) {
      out.push(`<span class="diff-add">+ ${escapeHtml(line)}</span>`);
    } else {
      out.push(`<span>  ${escapeHtml(line)}</span>`);
    }
  });
  return out.join('\n') || 'Изменений не обнаружено.';
}
