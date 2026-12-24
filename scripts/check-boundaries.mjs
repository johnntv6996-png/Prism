/**
 * @fileoverview Линтер архитектурных границ PRISM v1.0 (ТЗ 13, 15, 16 — Этап P0/P6).
 * Проверяет соблюдение гексагональной архитектуры и микроядерных ограничений:
 * 1. Слой `js/core` не зависит от `domain`, `ui`, `storage`, `adapters`, `engine`.
 * 2. Чистый слой `js/domain` не обращается к браузерному DOM (`document`, `window`, `indexedDB`)
 *    и не импортирует модули из `ui`, `storage`, `adapters`.
 * 3. Отсутствуют циклические зависимости между модулями.
 * 4. Соблюдаются относительные пути (`./` или `../`) для корректной работы на GitHub Pages (ADR-01).
 *
 * Запуск: `node scripts/check-boundaries.mjs`
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT_DIR, 'js');

/**
 * Рекурсивно собирает все .js и .mjs файлы в директории.
 * @param {string} dir
 * @returns {string[]}
 */
function collectJsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && /\.(js|mjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Извлекает пути статических и динамических импортов из исходного кода.
 * @param {string} content
 * @returns {string[]}
 */
function extractImports(content) {
  const imports = [];
  const staticRegex = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynamicRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  let match;
  while ((match = staticRegex.exec(content)) !== null) {
    imports.push(match[1]);
  }
  while ((match = dynamicRegex.exec(content)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

/**
 * Определяет архитектурный слой файла по его относительному пути.
 * @param {string} relPath
 * @returns {string}
 */
function getLayer(relPath) {
  const normalized = relPath.replace(/\/g, '/');
  if (normalized.startsWith('js/core/')) return 'core';
  if (normalized.startsWith('js/domain/')) return 'domain';
  if (normalized.startsWith('js/storage/')) return 'storage';
  if (normalized.startsWith('js/security/')) return 'security';
  if (normalized.startsWith('js/adapters/')) return 'adapters';
  if (normalized.startsWith('js/engine/')) return 'engine';
  if (normalized.startsWith('js/sync/')) return 'sync';
  if (normalized.startsWith('js/presets/')) return 'presets';
  if (normalized.startsWith('js/workers/')) return 'workers';
  if (normalized.startsWith('js/ui/')) return 'ui';
  return 'root';
}

const FORBIDDEN_IMPORTS_BY_LAYER = {
  core: new Set(['domain', 'storage', 'security', 'adapters', 'engine', 'sync', 'presets', 'workers', 'ui']),
  domain: new Set(['storage', 'adapters', 'engine', 'sync', 'ui', 'workers']),
  storage: new Set(['ui', 'engine', 'adapters']),
  security: new Set(['ui', 'engine', 'adapters']),
  adapters: new Set(['ui', 'engine', 'storage']),
  engine: new Set(['ui', 'storage'])
};

const DOM_GLOBALS_REGEX = /(document|window|HTMLElement|localStorage|sessionStorage|indexedDB)/;

function runBoundaryCheck() {
  const files = collectJsFiles(JS_DIR);
  const errors = [];
  const dependencyGraph = new Map();

  for (const filePath of files) {
    const relPath = path.relative(ROOT_DIR, filePath).replace(/\/g, '/');
    const layer = getLayer(relPath);
    const content = fs.readFileSync(filePath, 'utf-8');
    const imports = extractImports(content);
    const resolvedDeps = [];

    // Проверка запрета прямого обращения к DOM в чистых слоях core и domain
    if (layer === 'core' || layer === 'domain') {
      const codeWithoutComments = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      const domMatch = DOM_GLOBALS_REGEX.exec(codeWithoutComments);
      if (domMatch) {
        errors.push(
          `[DOM-LEAK] ${relPath} (слой "${layer}") обращается к запрещённому браузерному API: "${domMatch[1]}"`
        );
      }
    }

    for (const spec of imports) {
      // Проверка относительных путей для совместимости с GitHub Pages (ADR-01)
      if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('https://')) {
        errors.push(`[PATH-ERROR] ${relPath}: импорт "${spec}" должен использовать относительный путь (./ или ../)`);
        continue;
      }

      if (spec.startsWith('.')) {
        const targetAbs = path.resolve(path.dirname(filePath), spec);
        const targetRel = path.relative(ROOT_DIR, targetAbs).replace(/\/g, '/');
        resolvedDeps.push(targetRel);

        if (!fs.existsSync(targetAbs)) {
          errors.push(`[BROKEN-IMPORT] ${relPath}: импортируемый файл не найден -> ${targetRel}`);
        }

        const targetLayer = getLayer(targetRel);
        const forbidden = FORBIDDEN_IMPORTS_BY_LAYER[layer];
        if (forbidden && forbidden.has(targetLayer)) {
          errors.push(
            `[BOUNDARY-VIOLATION] ${relPath} (слой "${layer}") не может импортировать ${targetRel} (слой "${targetLayer}")`
          );
        }
      }
    }

    dependencyGraph.set(relPath, resolvedDeps);
  }

  // Поиск циклических зависимостей (DFS)
  const visited = new Set();
  const recursionStack = new Set();

  function detectCycle(node, trail) {
    visited.add(node);
    recursionStack.add(node);

    for (const neighbor of dependencyGraph.get(node) || []) {
      if (!visited.has(neighbor)) {
        detectCycle(neighbor, [...trail, neighbor]);
      } else if (recursionStack.has(neighbor)) {
        const cycleStart = trail.indexOf(neighbor);
        const cyclePath = [...trail.slice(cycleStart), neighbor].join(' -> ');
        errors.push(`[CYCLE] Обнаружена циклическая зависимость: ${cyclePath}`);
      }
    }

    recursionStack.delete(node);
  }

  for (const node of dependencyGraph.keys()) {
    if (!visited.has(node)) {
      detectCycle(node, [node]);
    }
  }

  if (errors.length > 0) {
    console.error(`Проверка архитектурных границ PRISM провалена (${errors.length} ошибок):\n`);
    for (const err of errors) {
      console.error(`  ✖ ${err}`);
    }
    process.exit(1);
  }

  console.log(`✔ Архитектурные границы PRISM проверены успешно (${files.length} модулей, 0 нарушений, 0 циклов).`);
}

runBoundaryCheck();
