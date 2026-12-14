// ==========================================
// ПОДСВЕТКА СИНТАКСИСА
// ==========================================

import { escapeHtml } from '/Prism/tools/dom.js';

const KW = new Set((
  'const let var function return if else for while do switch case break continue new class extends super ' +
  'import export from default async await try catch finally throw typeof instanceof in of this null undefined ' +
  'true false void delete yield static get set def lambda print pass None True False elif and or not is as with ' +
  'self int float str bool public private protected interface type enum struct fn pub use mod impl let mut'
).split(' '));

const HASH = new Set(['py', 'python', 'sh', 'bash', 'shell', 'yaml', 'yml', 'toml', 'rb', 'ruby']);
const CSSL = new Set(['css', 'scss', 'less']);
const HTML = new Set(['html', 'xml', 'svg', 'htm']);

const RE_STR = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/;
const RE_NUM = /\b\d+(?:\.\d+)?\b/;
const RE_WORD = /\b[A-Za-z_$][\w$]*\b/;
const RE_TAG = /<\/?[a-zA-Z][\w-]*/;
const C_SLASH = /\/\/[^\n]*|\/\*[\s\S]*?\*\//;
const C_HASH = /#[^\n]*/;
const C_CSS = /\/\*[\s\S]*?\*\//;
const C_HTML = /<!--[\s\S]*?-->/;

const cache = {};

function getRe(lang) {
  const isHtml = HTML.has(lang);
  const key = HASH.has(lang) ? 'hash' : CSSL.has(lang) ? 'css' : isHtml ? 'html' : 'slash';
  if (!cache[key]) {
    const c = key === 'hash' ? C_HASH : key === 'css' ? C_CSS : key === 'html' ? C_HTML : C_SLASH;
    const last = key === 'html' ? RE_TAG : RE_WORD;
    cache[key] = new RegExp(`(${c.source})|(${RE_STR.source})|(${RE_NUM.source})|(${last.source})`, 'g');
  }
  cache[key].lastIndex = 0;
  return cache[key];
}

export function highlight(code, lang = '') {
  const l = String(lang || '').toLowerCase();
  if (!code || code.length > 30000) return escapeHtml(code);
  const isHtml = HTML.has(l);
  const re = getRe(l);
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(code)) !== null) {
    out += escapeHtml(code.slice(last, m.index));
    const t = m[0];
    let cls = null;
    if (m[1] !== undefined) cls = 'c';
    else if (m[2] !== undefined) cls = 's';
    else if (m[3] !== undefined) cls = 'n';
    else if (isHtml || KW.has(t)) cls = 'k';
    out += cls ? `<span class="tok-${cls}">${escapeHtml(t)}</span>` : escapeHtml(t);
    last = re.lastIndex;
    if (t.length === 0) re.lastIndex++;
  }
  return out + escapeHtml(code.slice(last));
} 
