/**
 * @fileoverview Реестр команд с поддержкой синхронного и асинхронного Undo/Redo (Ctrl+Z / Ctrl+Y — ТЗ 1, 13).
 * @module core/command-registry
 */

export class CommandRegistry {
  constructor(bus = null) {
    this._bus = bus;
    this._commands = new Map();
    this._undoStack = [];
    this._redoStack = [];
    this._maxHistory = 50;
  }

  register(def) {
    if (!def || !def.id || typeof def.execute !== 'function') {
      throw new Error('Команда должна содержать id и функцию execute.');
    }
    this._commands.set(def.id, {
      id: def.id,
      title: def.title || def.id,
      shortcut: def.shortcut || null,
      execute: def.execute,
      undo: typeof def.undo === 'function' ? def.undo : null
    });
  }

  listCommands() {
    return Array.from(this._commands.values()).map(({ id, title, shortcut }) => ({ id, title, shortcut }));
  }

  async execute(id, payload = {}) {
    const cmd = this._commands.get(id);
    if (!cmd) {
      throw new Error(`Неизвестная команда: ${id}`);
    }
    const undoToken = await cmd.execute(payload);
    if (cmd.undo) {
      this._undoStack.push({ id, payload, undoToken });
      if (this._undoStack.length > this._maxHistory) {
        this._undoStack.shift();
      }
      this._redoStack.length = 0;
    }
    this._bus?.emit('command:executed', { id, payload });
    return undoToken;
  }

  async undo() {
    const entry = this._undoStack.pop();
    if (!entry) return false;
    const cmd = this._commands.get(entry.id);
    if (cmd && cmd.undo) {
      await cmd.undo(entry.undoToken, entry.payload);
      this._redoStack.push(entry);
      this._bus?.emit('command:undone', { id: entry.id });
      return true;
    }
    return false;
  }

  async redo() {
    const entry = this._redoStack.pop();
    if (!entry) return false;
    const cmd = this._commands.get(entry.id);
    if (cmd) {
      const nextToken = await cmd.execute(entry.payload);
      this._undoStack.push({ ...entry, undoToken: nextToken });
      this._bus?.emit('command:redone', { id: entry.id });
      return true;
    }
    return false;
  }
}
