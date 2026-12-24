/**
 * @fileoverview Алгоритм 3-Way Merge для слияния конфигураций и комнат при импорте (ТЗ 10, 15).
 * Сравнивает базовый снимок (Base), локальную версию (Local) и импортируемую версию (Incoming).
 * @module sync/three-way-merge
 */

/**
 * Выполняет трёстороннее слияние массивов сущностей по полю `id` (агенты, правила маршрутизации, сообщения).
 * @param {Array<Object>} baseList
 * @param {Array<Object>} localList
 * @param {Array<Object>} incomingList
 * @returns {{
 *   merged: Array<Object>,
 *   conflicts: Array<{ id: string, base: any, local: any, incoming: any }>
 * }}
 */
export function threeWayMergeEntityList(baseList = [], localList = [], incomingList = []) {
  const baseMap = new Map((baseList || []).map((item) => [item.id, item]));
  const localMap = new Map((localList || []).map((item) => [item.id, item]));
  const incomingMap = new Map((incomingList || []).map((item) => [item.id, item]));

  const allIds = new Set([...baseMap.keys(), ...localMap.keys(), ...incomingMap.keys()]);
  const merged = [];
  const conflicts = [];

  for (const id of allIds) {
    const baseItem = baseMap.get(id);
    const localItem = localMap.get(id);
    const incomingItem = incomingMap.get(id);

    const baseStr = JSON.stringify(baseItem ?? null);
    const localStr = JSON.stringify(localItem ?? null);
    const incomingStr = JSON.stringify(incomingItem ?? null);

    // 1. Без изменений или идентичные правки с обеих сторон
    if (localStr === incomingStr) {
      if (localItem) merged.push(structuredClone(localItem));
      continue;
    }

    // 2. Изменилась только входящая версия
    if (localStr === baseStr) {
      if (incomingItem) merged.push(structuredClone(incomingItem));
      continue;
    }

    // 3. Изменилась только локальная версия
    if (incomingStr === baseStr) {
      if (localItem) merged.push(structuredClone(localItem));
      continue;
    }

    // 4. Конфликт: обе ветки изменили один и тот же элемент по-разному
    conflicts.push({
      id,
      base: baseItem ? structuredClone(baseItem) : null,
      local: localItem ? structuredClone(localItem) : null,
      incoming: incomingItem ? structuredClone(incomingItem) : null
    });

    // По умолчанию до ручного разрешения в UI сохраняем локальную версию
    if (localItem) {
      merged.push(structuredClone(localItem));
    }
  }

  return { merged, conflicts };
}

/**
 * Выполняет 3-Way Merge двух версий комнаты (Workspace / Room) относительно общего предка.
 * @param {{
 *   baseWorkspace?: Object|null,
 *   localWorkspace: Object,
 *   incomingWorkspace: Object,
 *   resolutions?: Record<string, 'local'|'incoming'>
 * }} params
 */
export function threeWayMergeWorkspaces(params) {
  const {
    baseWorkspace = null,
    localWorkspace,
    incomingWorkspace,
    resolutions = {}
  } = params;

  const base = baseWorkspace || {
    name: localWorkspace.name,
    agents: [],
    routingRules: [],
    messages: [],
    memoryBank: {}
  };

  const agentsResult = threeWayMergeEntityList(
    base.agents,
    localWorkspace.agents,
    incomingWorkspace.agents
  );

  const rulesResult = threeWayMergeEntityList(
    base.routingRules,
    localWorkspace.routingRules,
    incomingWorkspace.routingRules
  );

  const messagesResult = threeWayMergeEntityList(
    base.messages,
    localWorkspace.messages,
    incomingWorkspace.messages
  );

  // Слияние словаря памяти Memory Bank
  const mergedMemory = { ...(base.memoryBank || {}) };
  const memoryConflicts = [];
  const allMemKeys = new Set([
    ...Object.keys(base.memoryBank || {}),
    ...Object.keys(localWorkspace.memoryBank || {}),
    ...Object.keys(incomingWorkspace.memoryBank || {})
  ]);

  for (const key of allMemKeys) {
    const bVal = base.memoryBank?.[key];
    const lVal = localWorkspace.memoryBank?.[key];
    const iVal = incomingWorkspace.memoryBank?.[key];

    if (lVal === iVal) {
      if (lVal !== undefined) mergedMemory[key] = lVal;
    } else if (lVal === bVal) {
      if (iVal !== undefined) mergedMemory[key] = iVal;
      else delete mergedMemory[key];
    } else if (iVal === bVal) {
      if (lVal !== undefined) mergedMemory[key] = lVal;
      else delete mergedMemory[key];
    } else {
      const choice = resolutions[`memory:${key}`];
      if (choice === 'incoming') {
        if (iVal !== undefined) mergedMemory[key] = iVal;
        else delete mergedMemory[key];
      } else if (choice === 'local') {
        if (lVal !== undefined) mergedMemory[key] = lVal;
        else delete mergedMemory[key];
      } else {
        memoryConflicts.push({ key, base: bVal ?? null, local: lVal ?? null, incoming: iVal ?? null });
        if (lVal !== undefined) mergedMemory[key] = lVal;
      }
    }
  }

  // Применение ручных разрешений конфликтов для списков
  const applyListResolutions = (list, conflictItems, prefix) => {
    const out = [...list];
    const unresolved = [];
    for (const c of conflictItems) {
      const choice = resolutions[`${prefix}:${c.id}`];
      if (choice === 'incoming') {
        const idx = out.findIndex((x) => x.id === c.id);
        if (c.incoming) {
          if (idx >= 0) out[idx] = structuredClone(c.incoming);
          else out.push(structuredClone(c.incoming));
        } else if (idx >= 0) {
          out.splice(idx, 1);
        }
      } else if (choice !== 'local') {
        unresolved.push(c);
      }
    }
    return { list: out, unresolved };
  };

  const finalAgents = applyListResolutions(agentsResult.merged, agentsResult.conflicts, 'agent');
  const finalRules = applyListResolutions(rulesResult.merged, rulesResult.conflicts, 'rule');
  const finalMessages = applyListResolutions(messagesResult.merged, messagesResult.conflicts, 'message');

  const mergedWorkspace = {
    ...structuredClone(localWorkspace),
    name:
      localWorkspace.name === base.name
        ? incomingWorkspace.name
        : localWorkspace.name,
    agents: finalAgents.list,
    routingRules: finalRules.list,
    messages: finalMessages.list,
    memoryBank: mergedMemory,
    updatedAt: Date.now()
  };

  const totalConflicts =
    finalAgents.unresolved.length +
    finalRules.unresolved.length +
    finalMessages.unresolved.length +
    memoryConflicts.length;

  return {
    workspace: mergedWorkspace,
    hasConflicts: totalConflicts > 0,
    conflicts: {
      agents: finalAgents.unresolved,
      rules: finalRules.unresolved,
      messages: finalMessages.unresolved,
      memory: memoryConflicts
    }
  };
}
