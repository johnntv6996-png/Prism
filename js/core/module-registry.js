/**
 * @fileoverview Реестр модулей и плагинов PRISM с изоляцией сбоев Error Boundary (ТЗ 3, 13, 15).
 * @module core/module-registry
 */

import { CORE_API_VERSION, CORE_EVENTS, MODULE_STATUS } from './types.js';

export class ModuleRegistry {
  constructor(context) {
    this._context = context;
    this._modules = new Map();
    this._mounted = new Map();
  }

  registerModule(definition) {
    if (!definition || typeof definition.id !== 'string' || !definition.id.trim()) {
      throw new Error('Модуль обязан содержать непустой строковый идентификатор id.');
    }
    if (!['panel', 'driver', 'parser', 'service'].includes(definition.kind)) {
      throw new Error(`Неизвестный тип модуля "${definition.kind}" для "${definition.id}".`);
    }
    const requiredMajor = String(definition.coreApiVersion || '').split('.')[0];
    const currentMajor = CORE_API_VERSION.split('.')[0];
    if (requiredMajor !== currentMajor) {
      throw new Error(
        `Несовместимая версия Core API для модуля "${definition.id}": требуется ${definition.coreApiVersion}, текущая ${CORE_API_VERSION}.`
      );
    }
    if (this._modules.has(definition.id)) {
      throw new Error(`Модуль с идентификатором "${definition.id}" уже зарегистрирован.`);
    }

    const entry = {
      id: definition.id,
      name: definition.name || definition.id,
      kind: definition.kind,
      icon: definition.icon || '◈',
      coreApiVersion: definition.coreApiVersion,
      settingsSchema: definition.settingsSchema || null,
      mount: definition.mount || null,
      status: MODULE_STATUS.REGISTERED,
      lastError: null
    };

    this._modules.set(entry.id, entry);
    this._context.bus?.emit(CORE_EVENTS.MODULE_REGISTERED, { id: entry.id, kind: entry.kind });
    return entry;
  }

  getModule(id) {
    return this._modules.get(id) || null;
  }

  listModules(filter = {}) {
    const all = Array.from(this._modules.values());
    if (filter.kind) {
      return all.filter((m) => m.kind === filter.kind);
    }
    return all;
  }

  getModulesByKind(kind) {
    return this.listModules({ kind });
  }

  mountModule(id, container) {
    const entry = this._modules.get(id);
    if (!entry) {
      throw new Error(`Невозможно смонтировать неизвестный модуль "${id}".`);
    }

    this.unmountModule(id);

    if (typeof entry.mount !== 'function') {
      entry.status = MODULE_STATUS.ACTIVE;
      return () => {};
    }

    const abortController = new AbortController();
    let userCleanup = null;

    try {
      userCleanup = entry.mount({
        ...this._context,
        container,
        signal: abortController.signal
      });
      entry.status = MODULE_STATUS.ACTIVE;
      entry.lastError = null;
    } catch (error) {
      abortController.abort();
      entry.status = MODULE_STATUS.ERROR;
      entry.lastError = error?.message || String(error);
      this._renderErrorBoundary(container, entry, error);
      this._context.bus?.emit(CORE_EVENTS.MODULE_ERROR, {
        moduleId: id,
        error: entry.lastError
      });
    }

    const dispose = () => {
      abortController.abort();
      if (typeof userCleanup === 'function') {
        try {
          userCleanup();
        } catch {
          // Изолируем ошибки при размонтировании
        }
      }
      if (container) {
        container.innerHTML = '';
      }
      this._mounted.delete(id);
    };

    this._mounted.set(id, dispose);
    return dispose;
  }

  unmountModule(id) {
    const dispose = this._mounted.get(id);
    if (dispose) {
      dispose();
    }
  }

  unmountAll() {
    for (const id of Array.from(this._mounted.keys())) {
      this.unmountModule(id);
    }
  }

  _renderErrorBoundary(container, entry, error) {
    if (!container) return;
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'error-boundary-box';
    box.setAttribute('role', 'alert');

    const title = document.createElement('strong');
    title.textContent = `Сбой модуля «${entry.name}» (${entry.id})`;

    const details = document.createElement('p');
    details.style.margin = '6px 0';
    details.textContent = error?.message || String(error);

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-secondary';
    retryBtn.textContent = 'Перезапустить панель';
    retryBtn.addEventListener('click', () => {
      this.mountModule(entry.id, container);
    });

    box.append(title, details, retryBtn);
    container.appendChild(box);
  }
}
