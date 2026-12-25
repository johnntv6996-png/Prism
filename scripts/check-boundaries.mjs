#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const JS_DIR = path.join(ROOT, 'js');

function walkJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkJsFiles(full));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      out.push(full);
    }
  }
  return out;
}

const files = walkJsFiles(JS_DIR);
const errors = [];
const graph = new Map();

const importRe = new RegExp("import\\s+(?:[^'\"]+from\\s+)?['\"]([^'\"]+)['\"]", 'g');
const domGlobalRe = new RegExp('\\b(?:document|window|localStorage|sessionStorage|indexedDB)\\b');

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const code = fs.readFileSync(file, 'utf8');
  const deps = [];

  importRe.lastIndex = 0;
  let m;
  while ((m = importRe.exec(code)) !== null) {
    const spec = m[1];
    if (!spec.startsWith('./') && !spec.startsWith('../')) {
      errors.push(`${rel}: запрещён абсолютный или внешний импорт "${spec}" (требуются относительные пути).`);
      continue;
    }
    const resolved = path.normalize(path.join(path.dirname(file), spec));
    const resolvedRel = path.relative(ROOT, resolved).replace(/\\/g, '/');
    deps.push(resolvedRel);

    if (!fs.existsSync(resolved)) {
      errors.push(`${rel}: несуществующий импорт "${spec}" -> ${resolvedRel}`);
    }
    if (rel.startsWith('js/core/') && !resolvedRel.startsWith('js/core/')) {
      errors.push(`${rel}: слой core не может импортировать ${resolvedRel}`);
    }
    if (rel.startsWith('js/domain/') && !resolvedRel.startsWith('js/domain/') && !resolvedRel.startsWith('js/core/')) {
      errors.push(`${rel}: слой domain может импортировать только core/domain, найдено ${resolvedRel}`);
    }
  }

  if (rel.startsWith('js/core/') || rel.startsWith('js/domain/')) {
    const stripped = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (domGlobalRe.test(stripped)) {
      errors.push(`${rel}: обнаружено обращение к браузерному DOM/Storage в чистом слое.`);
    }
  }

  graph.set(rel, deps);
}

// Проверка отсутствия циклических зависимостей
const visiting = new Set();
const visited = new Set();

function dfs(node, stack) {
  if (visiting.has(node)) {
    errors.push(`Обнаружена циклическая зависимость: ${[...stack, node].join(' -> ')}`);
    return;
  }
  if (visited.has(node)) return;
  visiting.add(node);
  for (const next of graph.get(node) || []) {
    dfs(next, [...stack, node]);
  }
  visiting.delete(node);
  visited.add(node);
}

for (const node of graph.keys()) {
  dfs(node, []);
}

if (errors.length > 0) {
  console.error('Ошибки архитектурных границ PRISM:');
  for (const err of errors) console.error(' - ' + err);
  process.exit(1);
}

console.log(`✓ Архитектурные границы проверены (${files.length} файлов, 0 циклов, 0 нарушений).`);
