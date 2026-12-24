/**
 * @fileoverview Слой репозиториев поверх IndexedDB с изоляцией UI/Domain и карантином битых записей (ТЗ 5, 10, 11).
 * @module storage/repositories
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';
import { createWorkspaceSchema, createStudioSchema } from '../domain/schemas.js';

export class StudioRepository {
  constructor(adapter) {
    this._adapter = adapter;
  }

  async getConfig() {
    const raw = await this._adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main');
    return createStudioSchema(raw || {});
  }

  async loadStudio() {
    return this.getConfig();
  }

  async saveConfig(partial) {
    const current = await this.getConfig();
    const next = {
      ...current,
      ...partial,
      id: 'main',
      updatedAt: Date.now()
    };
    await this._adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, next);
    return next;
  }

  async saveStudio(studioState) {
    return this.saveConfig(studioState);
  }
}

export class WorkspaceRepository {
  constructor(adapter) {
    this._adapter = adapter;
    this._ephemeralRooms = new Map();
  }

  async list() {
    const persisted = await this._adapter.getAll(STORAGE_DOMAINS.WORKSPACES);
    const valid = [];

    for (const item of persisted) {
      if (!item || typeof item !== 'object' || !item.id || typeof item.name !== 'string') {
        await this._adapter.moveToQuarantine(
          STORAGE_DOMAINS.WORKSPACES,
          item,
          'Повреждённая запись комнаты (отсутствует id или name)'
        );
        continue;
      }
      valid.push(createWorkspaceSchema(item));
    }

    const ephemeralList = Array.from(this._ephemeralRooms.values());
    return [...ephemeralList, ...valid].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async getById(id) {
    if (this._ephemeralRooms.has(id)) {
      return structuredClone(this._ephemeralRooms.get(id));
    }
    const raw = await this._adapter.get(STORAGE_DOMAINS.WORKSPACES, id);
    if (!raw) return null;
    if (!raw.id || typeof raw.name !== 'string') {
      await this._adapter.moveToQuarantine(STORAGE_DOMAINS.WORKSPACES, raw, 'Некорректная структура комнаты');
      return null;
    }
    return createWorkspaceSchema(raw);
  }

  async save(workspace) {
    const normalized = createWorkspaceSchema({
      ...workspace,
      updatedAt: Date.now()
    });

    if (normalized.ephemeral) {
      this._ephemeralRooms.set(normalized.id, normalized);
      return structuredClone(normalized);
    }

    await this._adapter.put(STORAGE_DOMAINS.WORKSPACES, normalized);
    return normalized;
  }

  async duplicate(id, newName) {
    const source = await this.getById(id);
    if (!source) throw new Error(`Комната "${id}" не найдена.`);
    const copy = createWorkspaceSchema({
      ...structuredClone(source),
      id: `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: newName || `${source.name} (Копия)`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    return this.save(copy);
  }

  async archive(id, archived = true) {
    const room = await this.getById(id);
    if (!room) throw new Error(`Комната "${id}" не найдена.`);
    room.archived = Boolean(archived);
    return this.save(room);
  }

  async remove(id) {
    if (this._ephemeralRooms.has(id)) {
      this._ephemeralRooms.delete(id);
      return;
    }
    await this._adapter.delete(STORAGE_DOMAINS.WORKSPACES, id);
  }
}
