/**
 * @fileoverview Реестр модулей и плагинов с проверкой контракта Core API и Error Boundary (ТЗ 3, 13).
 * @module core/module-registry
 */

import { CORE_API_VERSION, CORE_EVENTS } from './types.js';

export class ModuleRegistry {
  /**
   * @param {{
   *   eventBus: import('./event-bus.js').TypedEventBus,
   *   commandRegistry: import('./command-registry.js').CommandRegistry,
   *   stateStore: import('./state-store.js').StateStore,
   *   coreApiVersion?: string
   * }} deps
   */
  constructor(deps) {
    this._bus = deps.eventBus;
    this._commands = deps.commandRegistry;
    this._store = deps.stateStore;
    this._coreApiVersion = deps.coreApiVersion || CORE_API_VERSION;

    /** @type {Map<string, import('./types.js').PrismModuleDefinition>} */
    this._modules = new Map();
    /** @type {Map<string, AbortController>} */
    this._mountControllers = new Map();
  }

  /**
   * Декларативная регистрация модуля без хардкода в ядре (ADR-03).
   * @param {import('./types.js').PrismModuleDefinition} definition
   */
  registerModule(definition) {
    this._validateContract(definition);

    if (this._modules.has(definition.id)) {
      throw new Error(`Модуль "${definition.id}" уже зарегистрирован.`);
    }

    const frozenDef = Object.freeze({ ...definition });
    this._modules.set(frozenDef.id, frozenDef);

    if (typeof frozenDef.init === 'function') {
      try {
        frozenDef.init(this._createContext(frozenDef.id));
      } catch (err) {
        this._reportModuleError(frozenDef.id, 'init', err);
      }
    }

    this._bus?.emit(CORE_EVENTS.MODULE_REGISTERED, {
      id: frozenDef.id,
      kind: frozenDef.kind,
      slot: frozenDef.slot || null
    });

    return () => this.unregisterModule(frozenDef.id);
  }

  /**
   * Монтирование UI-модуля в контейнер с привязанным AbortController (ТЗ 13).
   * @param {string} moduleId
   * @param {HTMLElement} container
   */
  async mountModule(moduleId, container) {
    const mod = this._modules.get(moduleId);
    if (!mod) {
      throw new Error(`Модуль "${moduleId}" не найден в реестре.`);
    }

    this.unmountModule(moduleId);

    const controller = new AbortController();
    this._mountControllers.set(moduleId, controller);

    if (typeof mod.mount === 'function') {
      try {
        await mod.mount(container, this._createContext(moduleId), controller.signal);
      } catch (err) {
        this._reportModuleError(moduleId, 'mount', err);
        this._renderFallbackBoundary(container, mod, err);
      }
    }
  }

  /**
   * Безопасное размонтирование модуля и автоматическое снятие всех подписок.
   * @param {string} moduleId
   */
  unmountModule(moduleId) {
    const controller = this._mountControllers.get(moduleId);
    if (controller) {
      controller.abort();
      this._mountControllers.delete(moduleId);
    }

    const mod = this._modules.get(moduleId);
    if (mod && typeof mod.unmount === 'function') {
      try {
        mod.unmount();
      } catch (err) {
        this._reportModuleError(moduleId, 'unmount', err);
      }
    }
  }

  /**
   * Полное удаление модуля из реестра.
   * @param {string} moduleId
   */
  unregisterModule(moduleId) {
    this.unmountModule(moduleId);
    if (this._modules.delete(moduleId)) {
      this._bus?.emit(CORE_EVENTS.MODULE_UNREGISTERED, { id: moduleId });
    }
  }

  /**
   * Возвращает список модулей по фильтрам (категория, слот, режим Simple/Pro).
   * @param {{ kind?: string, slot?: string, mode?: 'simple'|'pro' }} [filter]
   */
  getModules(filter = {}) {
    const result = [];
    for (const mod of this._modules.values()) {
      if (filter.kind && mod.kind !== filter.kind) continue;
      if (filter.slot && mod.slot !== filter.slot) continue;
      if (filter.mode === 'simple' && mod.proOnly) continue;
      result.push(mod);
    }
    return result;
  }

  /**
   * Проверка контракта и совместимости версий Core API (ТЗ 3, 15).
   * @param {any} def
   */
  _validateContract(def) {
    if (!def || typeof def !== 'object') {
      throw new TypeError('Определение модуля должно быть объектом.');
    }
    if (!def.id || typeof def.id !== 'string') {
      throw new TypeError('Модуль обязан указать строковый id.');
    }
    if (!def.name || typeof def.name !== 'string') {
      throw new TypeError(`Модуль "${def.id}" обязан указать name.`);
    }
    if (!def.kind || !['panel', 'driver', 'parser', 'service'].includes(def.kind)) {
      throw new TypeError(`Модуль "${def.id}" указал недопустимый kind: "${def.kind}".`);
    }
    if (def.coreApiVersion !== this._coreApiVersion) {
      throw new Error(
        `Несовместимая версия Core API в модуле "${def.id}": ожидается ${this._coreApiVersion}, получено ${def.coreApiVersion}.`
      );
    }
    if (def.kind === 'panel' && typeof def.mount !== 'function') {
      throw new TypeError(`UI-панель "${def.id}" обязана реализовать метод mount().`);
    }
  }

  _createContext(moduleId) {
    return Object.freeze({
      moduleId,
      bus: this._bus,
      commands: this._commands,
      store: this._store,
      registry: this
    });
  }

  _reportModuleError(moduleId, phase, error) {
    console.error(`[PRISM ErrorBoundary] Сбой в модуле "${moduleId}" (${phase}):`, error);
    this._bus?.emit(CORE_EVENTS.MODULE_ERROR, {
      moduleId,
      phase,
      message: error instanceof Error ? error.message : String(error)
    });
  }

  _renderFallbackBoundary(container, mod, error) {
    if (!container || typeof container.replaceChildren !== 'function') return;
    const box = container.ownerDocument.createElement('div');
    box.className = 'error-boundary-box';
    box.setAttribute('role', 'alert');
    box.textContent = `Ошибка панели «${mod.name}»: ${error instanceof Error ? error.message : String(error)}`;
    container.replaceChildren(box);
  }
}
