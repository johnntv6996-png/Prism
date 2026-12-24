/**
 * @fileoverview Контрольные точки (Checkpoints), сравнение снимков (Diff),
 * неразрушающий откат (Rewind с авто-снимком) и ответвление новой комнаты (Branch — ТЗ 4, 5, 8).
 * @module engine/checkpoint-manager
 */

/**
 * Создаёт снимок состояния комнаты и времени выполнения.
 * @param {{
 *   workspace: Object,
 *   runtime?: Object,
 *   label?: string,
 *   auto?: boolean
 * }} params
 */
export function createCheckpointRecord(params) {
  const { workspace, runtime = {}, label, auto = false } = params;
  const messages = Array.isArray(workspace.messages) ? workspace.messages : [];
  const lastMsg = messages[messages.length - 1] || null;

  return {
    id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: label || (auto ? 'Автоснимок перед запуском' : `Контрольная точка (${messages.length} сообщ.)`),
    auto: Boolean(auto),
    createdAt: Date.now(),
    anchorMessageId: lastMsg?.id || null,
    messageCount: messages.length,
    workspaceSnapshot: structuredClone(workspace),
    runtimeSummary: {
      stepCount: Number(runtime.stepCount || 0),
      totalTokens: Number(runtime.totalTokens || 0),
      estimatedCostUsd: Number(runtime.estimatedCostUsd || 0)
    }
  };
}

/**
 * Неразрушающий откат в текущей комнате (Rewind — ТЗ 8):
 * создаёт автоматический Checkpoint текущего состояния и удаляет сообщения ниже выбранной точки.
 * @param {{
 *   workspace: Object,
 *   runtime?: Object,
 *   targetMessageId?: string,
 *   checkpointId?: string
 * }} params
 * @returns {{ workspace: Object, backupCheckpoint: Object }}
 */
export function rewindWorkspace(params) {
  const { workspace, runtime = {}, targetMessageId, checkpointId } = params;
  const nextWorkspace = structuredClone(workspace);

  // Обязательный автоснимок текущего состояния перед удалением хвоста (ТЗ 5 PR-CHAT-04, ТЗ 8)
  const backupCheckpoint = createCheckpointRecord({
    workspace: nextWorkspace,
    runtime,
    label: 'Автобэкап перед Rewind',
    auto: true
  });

  if (checkpointId) {
    const foundCp = (nextWorkspace.checkpoints || []).find((c) => c.id === checkpointId);
    if (!foundCp) {
      throw new Error(`Контрольная точка "${checkpointId}" не найдена.`);
    }
    const preservedCheckpoints = [...(nextWorkspace.checkpoints || []), backupCheckpoint];
    const restored = structuredClone(foundCp.workspaceSnapshot);
    restored.checkpoints = preservedCheckpoints;
    return { workspace: restored, backupCheckpoint };
  }

  if (targetMessageId) {
    const idx = nextWorkspace.messages.findIndex((m) => m.id === targetMessageId);
    if (idx === -1) {
      throw new Error(`Сообщение "${targetMessageId}" не найдено для отката.`);
    }
    nextWorkspace.messages = nextWorkspace.messages.slice(0, idx + 1);
  }

  nextWorkspace.checkpoints = [...(nextWorkspace.checkpoints || []), backupCheckpoint];
  return { workspace: nextWorkspace, backupCheckpoint };
}

/**
 * Ответвление новой независимой комнаты до выбранного сообщения без изменения исходной ветки (Branch — ТЗ 8).
 * @param {{
 *   workspace: Object,
 *   targetMessageId?: string,
 *   newRoomName?: string
 * }} params
 * @returns {Object} Новая комната
 */
export function branchWorkspace(params) {
  const { workspace, targetMessageId, newRoomName } = params;
  const branched = structuredClone(workspace);

  branched.id = `room-branch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  branched.name = newRoomName || `${workspace.name} (ветка)`;
  branched.ephemeral = false;

  if (targetMessageId) {
    const idx = branched.messages.findIndex((m) => m.id === targetMessageId);
    if (idx !== -1) {
      branched.messages = branched.messages.slice(0, idx + 1);
    }
  }

  return branched;
}

/**
 * Вычисляет разницу (Diff) между двумя контрольными точками или снимками комнаты (ТЗ 4, 8).
 * @param {Object} snapshotA
 * @param {Object} snapshotB
 */
export function diffWorkspaceSnapshots(snapshotA, snapshotB) {
  const msgsA = snapshotA?.messages || [];
  const msgsB = snapshotB?.messages || [];
  const idsA = new Set(msgsA.map((m) => m.id));
  const idsB = new Set(msgsB.map((m) => m.id));

  const addedMessages = msgsB.filter((m) => !idsA.has(m.id));
  const removedMessages = msgsA.filter((m) => !idsB.has(m.id));

  const memA = snapshotA?.memoryBank || {};
  const memB = snapshotB?.memoryBank || {};
  const allMemKeys = new Set([...Object.keys(memA), ...Object.keys(memB)]);
  const memoryChanges = [];

  for (const key of allMemKeys) {
    if (memA[key] !== memB[key]) {
      memoryChanges.push({
        key,
        before: memA[key] ?? null,
        after: memB[key] ?? null
      });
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
