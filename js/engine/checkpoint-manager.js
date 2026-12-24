/**
 * @fileoverview Контрольные точки (Checkpoints), Diff, Rewind и Branching (ТЗ 4, 8).
 * @module engine/checkpoint-manager
 */

import { createWorkspaceSchema } from '../domain/schemas.js';

export function createCheckpointRecord(workspace, label = '') {
  const snap = structuredClone(workspace);
  return {
    id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: label || `Снимок (${snap.messages.length} сообщ.)`,
    createdAt: Date.now(),
    messageCount: snap.messages.length,
    snapshot: {
      messages: snap.messages,
      memoryBank: snap.memoryBank,
      ttlPins: snap.ttlPins,
      routingRules: snap.routingRules,
      agents: snap.agents
    }
  };
}

export function diffWorkspaceSnapshots(snapA, snapB) {
  const msgsA = snapA?.messages || [];
  const msgsB = snapB?.messages || [];
  const idsA = new Set(msgsA.map((m) => m.id));
  const idsB = new Set(msgsB.map((m) => m.id));

  const addedMessages = msgsB.filter((m) => !idsA.has(m.id));
  const removedMessages = msgsA.filter((m) => !idsB.has(m.id));

  const memA = snapA?.memoryBank || {};
  const memB = snapB?.memoryBank || {};
  const memoryChanges = [];

  for (const key of new Set([...Object.keys(memA), ...Object.keys(memB)])) {
    if (JSON.stringify(memA[key]) !== JSON.stringify(memB[key])) {
      memoryChanges.push({ key, before: memA[key] ?? null, after: memB[key] ?? null });
    }
  }

  return {
    addedMessagesCount: addedMessages.length,
    removedMessagesCount: removedMessages.length,
    addedMessages,
    removedMessages,
    memoryChanges
  };
}

export function rewindWorkspace(workspace, targetMessageId) {
  const idx = workspace.messages.findIndex((m) => m.id === targetMessageId);
  if (idx === -1) {
    throw new Error(`Сообщение "${targetMessageId}" не найдено для выполнения Rewind.`);
  }

  const autoCheckpoint = createCheckpointRecord(
    workspace,
    `Авто-бэкап перед Rewind (до ${workspace.messages.length} сообщ.)`
  );

  const nextWorkspace = structuredClone(workspace);
  nextWorkspace.messages = nextWorkspace.messages.slice(0, idx + 1);
  nextWorkspace.updatedAt = Date.now();

  return {
    workspace: nextWorkspace,
    autoCheckpoint
  };
}

export function branchWorkspace(workspace, targetMessageId, newRoomName) {
  const idx = workspace.messages.findIndex((m) => m.id === targetMessageId);
  if (idx === -1) {
    throw new Error(`Сообщение "${targetMessageId}" не найдено для создания ветки Branch.`);
  }

  const branched = createWorkspaceSchema({
    ...structuredClone(workspace),
    id: `room-branch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: newRoomName || `${workspace.name} (Ветка)`,
    messages: structuredClone(workspace.messages.slice(0, idx + 1)),
    createdAt: Date.now(),
    updatedAt: Date.now()
  });

  return branched;
}

export class CheckpointManager {
  createCheckpoint(workspace, label = '') {
    return createCheckpointRecord(workspace, label);
  }

  diff(snapA, snapB) {
    return diffWorkspaceSnapshots(snapA, snapB);
  }

  rewind(workspace, targetMessageId) {
    return rewindWorkspace(workspace, targetMessageId);
  }

  branch(workspace, targetMessageId, newRoomName) {
    return branchWorkspace(workspace, targetMessageId, newRoomName);
  }
}
