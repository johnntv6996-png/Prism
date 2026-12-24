/**
 * @fileoverview Слой репозиториев, изолирующий IndexedDB от UI и бизнес-логики (ТЗ 5, 10).
 * @module storage/repositories
 */

import { STORAGE_DOMAINS } from './idb-adapter.js';
import { createWorkspaceSchema } from '../domain/schemas.js';

export class StudioRepository {
  /**
   * @param {import('./idb-adapter.js').IdbAdapter} adapter
   */
  constructor(adapter) {
    this._adapter = adapter;
  }

  async loadConfig() {
    const rec = await this._adapter.get(STORAGE_DOMAINS.STUDIO_CONFIG, 'main_config');
    return rec?.data || null;
  }

  async saveConfig(studioState) {
    await this._adapter.put(STORAGE_DOMAINS.STUDIO_CONFIG, {
      id: 'main_config',
      updatedAt: Date.now(),
      data: structuredClone(studioState)
    });
  }
}

export class WorkspaceRepository {
  /**
   * @param {import('./idb-adapter.js').IdbAdapter} adapter
   */
  constructor(adapter) {
    this._adapter = adapter;
  }

  async list() {
    const records = await this._adapter.getAll(STORAGE_DOMAINS.WORKSPACES);
    const valid = [];
    for (const rec of records) {
      if (!rec || typeof rec !== 'object' || !rec.id) {
        await this._adapter.quarantine(STORAGE_DOMAINS.WORKSPACES, rec, 'Некорректная запись комнаты');
        continue;
      }
      valid.push(rec);
    }
    return valid.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async getById(id) {
    const rec = await this._adapter.get(STORAGE_DOMAINS.WORKSPACES, id);
    return rec || null;
  }

  async save(workspace) {
    // Приватные комнаты в режиме Ephemeral Room не записываются на диск (ТЗ 11)
    if (workspace?.ephemeral) {
      return workspace;
    }
    const normalized = createWorkspaceSchema(workspace);
    const record = {
      ...normalized,
      archived: Boolean(workspace.archived),
      updatedAt: Date.now()
    };
    await this._adapter.put(STORAGE_DOMAINS.WORKSPACES, record);
    return record;
  }

  async duplicate(id, newName) {
    const source = await this.getById(id);
    if (!source) {
      throw new Error(`Комната "${id}" не найдена.`);
    }
    const copy = structuredClone(source);
    copy.id = `room-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    copy.name = newName || `${source.name} (копия)`;
    copy.ephemeral = false;
    return this.save(copy);
  }

  async archive(id, archived = true) {
    const source = await this.getById(id);
    if (!source) return null;
    source.archived = Boolean(archived);
    return this.save(source);
  }

  async remove(id) {
    await this._adapter.delete(STORAGE_DOMAINS.WORKSPACES, id);
  }
}
