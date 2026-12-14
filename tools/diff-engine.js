// ==========================================
// СРАВНЕНИЕ ТЕКСТА (DIFF)
// ==========================================

import { escapeHtml } from '/Prism/tools/dom.js';

const CONTEXT = 3;

function lcsOps(a, b) {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j]
        ? dp[(i + 1) * w + j + 1] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: '=', n: j + 1, s: a[i] }); i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ t: '-', n: i + 1, s: a[i] }); i++; }
    else { ops.push({ t: '+', n: j + 1, s: b[j] }); j++; }
  }
  while (i < n) { ops.push({ t: '-', n: i + 1, s: a[i] }); i++; }
  while (j < m) { ops.push({ t: '+', n: j + 1, s: b[j] }); j++; }
  return ops;
}

function simpleOps(a, b) {
  return [
    ...a.map((s, i) => ({ t: '-', n: i + 1, s })),
    ...b.map((s, j) => ({ t: '+', n: j + 1, s }))
  ];
}

export function buildDiffHtml(oldText, newText) {
  const o = oldText || '';
  const nw = newText || '';
  if (o === nw) return 'Изменений не обнаружено.';
  const a = o.split('\n');
  const b = nw.split('\n');
  const ops = a.length * b.length > 4000000 ? simpleOps(a, b) : lcsOps(a, b);

  const keep = new Array(ops.length).fill(false);
  let added = 0;
  let removed = 0;
  ops.forEach((op, idx) => {
    if (op.t === '=') return;
    if (op.t === '+') added++; else removed++;
    for (let k = Math.max(0, idx - CONTEXT); k <= Math.min(ops.length - 1, idx + CONTEXT); k++) keep[k] = true;
  });

  const cls = { '+': 'diff-add', '-': 'diff-del', '=': 'diff-ctx' };
  let html = `<div class="diff-stat"><span class="plus">+${added}</span> <span class="minus">−${removed}</span></div>`;
  let skipped = 0;
  ops.forEach((op, idx) => {
    if (!keep[idx]) { skipped++; return; }
    if (skipped) {
      html += `<span class="diff-sep">⋯ ${skipped} неизменённых строк ⋯</span>`;
      skipped = 0;
    }
    html += `<span class="diff-line ${cls[op.t]}"><i>${op.n}</i><b>${op.t === '=' ? ' ' : op.t}</b>${escapeHtml(op.s)}</span>`;
  });
  if (skipped) html += `<span class="diff-sep">⋯ ${skipped} неизменённых строк ⋯</span>`;
  return html;
} 
