/**
 * @fileoverview Реестр команд с поддержкой Undo/Redo (Command Pattern — ТЗ 1, 12, 13).
 * @module core/command-registry
 */

import { CORE_EVENTS } from './types.js';

/**
 * @typedef {Object} CommandDefinition
 * @property {string} id - Уникальный идентификатор команды (например, 'transport.play').
 * @property {string} title - Название команды для Command Palette (Ctrl+K).
 * @property {string} [category] - Категория команды.
 * @property {string} [shortcut] - Горячая клавиша (например, 'F10', 'Ctrl+K').
 * @property {(args?: any) => any} execute - Основное действие.
 * @property {(args?: any, result?: any) => any} [undo] - Откат действия (делает команду отменяемой).
 * @property {(args?: any) => boolean} [when] - Условие доступности команды.
 */

export class CommandRegistry {
  /**
   * @param {import('./event-bus.js').TypedEventBus} eventBus
   * @param {{ maxHistory?: number }} [options]
   */
  constructor(eventBus, options = {}) {
    this._bus = eventBus;
    this._maxHistory = options.maxHistory ?? 50;
    /** @type {Map<string, CommandDefinition>} */
    this._commands = new Map();
    /** @type {Array<{ id: string, args: any, result: any, timestamp: number }>} */
    this._undoStack = [];
    /** @type {Array<{ id: string, args: any, result: any, timestamp: number }>} */
    this._redoStack = [];
  }

  /**
   * Регистрация команды в реестре.
   * @param {CommandDefinition} def
   * @returns {() => void} Функция удаления команды
   */
  register(def) {
    if (!def || !def.id || typeof def.execute !== 'function') {
      throw new TypeError('Команда должна содержать id и функцию execute.');
    }
    this._commands.set(def.id, {
      category: 'Общие',
      ...def
    });
    return () => this.unregister(def.id);
  }

  /**
   * Удаление команды из реестра.
   * @param {string} id
   */
  unregister(id) {
    this._commands.delete(id);
  }

  /**
   * Выполнение зарегистрированной команды.
   * @param {string} id
   * @param {any} [args]
   * @returns {any}
   */
  execute(id, args) {
    const cmd = this._commands.get(id);
    if (!cmd) {
      throw new Error(`Команда "${id}" не зарегистрирована.`);
    }
    if (typeof cmd.when === 'function' && !cmd.when(args)) {
      return undefined;
    }

    const result = cmd.execute(args);

    if (typeof cmd.undo === 'function') {
      this._undoStack.push({
        id,
        args,
        result,
        timestamp: Date.now()
      });
      if (this._undoStack.length > this._maxHistory) {
        this._undoStack.shift();
      }
      this._redoStack.length = 0;
    }

    this._bus?.emit(CORE_EVENTS.COMMAND_EXECUTED, { id, args });
    return result;
  }

  /**
   * Отмена последней отменяемой команды (Ctrl+Z).
   * @returns {boolean}
   */
  undo() {
    while (this._undoStack.length > 0) {
      const entry = this._undoStack.pop();
      const cmd = this._commands.get(entry.id);
      if (cmd && typeof cmd.undo === 'function') {
        cmd.undo(entry.args, entry.result);
        this._redoStack.push(entry);
        this._bus?.emit(CORE_EVENTS.COMMAND_UNDONE, { id: entry.id });
        return true;
      }
    }
    return false;
  }

  /**
   * Повтор отменённой команды (Ctrl+Y).
   * @returns {boolean}
   */
  redo() {
    while (this._redoStack.length > 0) {
      const entry = this._redoStack.pop();
      const cmd = this._commands.get(entry.id);
      if (cmd && typeof cmd.execute === 'function') {
        const result = cmd.execute(entry.args);
        this._undoStack.push({ ...entry, result, timestamp: Date.now() });
        this._bus?.emit(CORE_EVENTS.COMMAND_REDONE, { id: entry.id });
        return true;
      }
    }
    return false;
  }

  /**
   * Возвращает список всех зарегистрированных команд для Command Palette.
   * @returns {Array<Omit<CommandDefinition, 'execute'|'undo'|'when'> & { available: boolean }>}
   */
  list() {
    const items = [];
    for (const cmd of this._commands.values()) {
      const available = typeof cmd.when === 'function' ? Boolean(cmd.when()) : true;
      items.push({
        id: cmd.id,
        title: cmd.title || cmd.id,
        category: cmd.category || 'Общие',
        shortcut: cmd.shortcut || '',
        available
      });
    }
    return items;
  }

  get canUndo() {
    return this._undoStack.length > 0;
  }

  get canRedo() {
    return this._redoStack.length > 0;
  }

  clearHistory() {
    this._undoStack.length = 0;
    this._redoStack.length = 0;
  }
}
