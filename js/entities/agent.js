// ==========================================
// СУЩНОСТЬ: ИИ-АГЕНТ И 4-СЛОЙНЫЙ ПРОМПТ (ТЗ 4.2, 5.1)
// ==========================================

export function createAgent(data = {}) {
  return {
    id: data.id || 'agent_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: String(data.name || 'Агент').trim().replace(/\s+/g, '_'),
    modelId: data.modelId || '',
    fallbackModelId: data.fallbackModelId || '',
    roleId: data.roleId || '',
    customCorePrompt: String(data.customCorePrompt || ''),
    customFormatRules: String(data.customFormatRules || ''),
    limits: {
      softWordsLimit: Math.max(0, Number(data.limits?.softWordsLimit) || 0),
      maxTokens: Math.max(0, Number(data.limits?.maxTokens) || 0),
      cooldownSec: Math.max(0, Number(data.limits?.cooldownSec) || 0),
      maxTurnsPerRound: Math.max(1, Number(data.limits?.maxTurnsPerRound) || 2),
      sessionBudget: Math.max(0, Number(data.limits?.sessionBudget) || 0), // 0 = безлимит
      memoryMode: data.limits?.memoryMode || 'full', // 'full' | 'window' | 'last_msg' | 'user_only'
      memoryWindowN: Math.max(1, Number(data.limits?.memoryWindowN) || 6),
      includePrivateChat: Boolean(data.limits?.includePrivateChat)
    },
    stats: {
      requestsUsed: Number(data.stats?.requestsUsed) || 0,
      tokensUsed: Number(data.stats?.tokensUsed) || 0
    }
  };
}

// Сборка 4-слойного системного промпта Агента (ТЗ 4.2)
export function buildAgentSystemPrompt(agent, context) {
  const { roles, roomParticipants, allAgents, judgeId, smartPin } = context;
  const preset = roles.find(r => r.id === agent.roleId) || {};

  // Слой 1: Ядро личности
  const layer1 = (agent.customCorePrompt || preset.corePrompt || 'Ты — полезный ИИ-ассистент.').trim();

  // Слой 2: Правила формата + мягкий лимит длины
  let layer2 = (agent.customFormatRules || preset.formatRules || '').trim();
  if (agent.limits.softWordsLimit > 0) {
    layer2 += `${layer2 ? '\n' : ''}Строго укладывай свой ответ примерно в ${agent.limits.softWordsLimit} слов, логически завершая мысль.`;
  }

  // Слой 3: Авто-контекст комнаты (собеседники, Судья, правила @упоминаний)
  const peers = roomParticipants
    .map(p => allAgents.find(a => a.id === p.agentId))
    .filter(a => a && a.id !== agent.id)
    .map(a => {
      const r = roles.find(x => x.id === a.roleId);
      const isJ = judgeId === a.id ? ' [СУДЬЯ КОМНАТЫ]' : '';
      return `- @${a.name} (${r ? r.name : 'Участник'})${isJ}`;
    });

  const judgeName = judgeId === 'user'
    ? 'Пользователь (человек)'
    : `@${allAgents.find(a => a.id === judgeId)?.name || 'Не назначен'}`;

  const layer3 = [
    `Твоё имя в комнате: @${agent.name}.`,
    `Судья комнаты: ${judgeName}.`,
    peers.length ? `Другие ИИ-участники в комнате:\n${peers.join('\n')}` : 'Других ИИ в комнате сейчас нет.',
    `Правило вызова: если тебе нужно передать слово конкретному участнику вне очереди, упомяни его через @Имя_участника.`
  ].join('\n');

  // Слой 4: Временное переопределение из Умного Закрепа (@all: и @Имя_ИИ:)
  const layer4Parts = [];
  if (smartPin && smartPin.trim()) {
    const lines = smartPin.split('\n');
    const generalLines = [];
    const targetPrefix = `@${agent.name.toLowerCase()}:`;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const lower = line.toLowerCase();
      if (lower.startsWith('@all:')) {
        layer4Parts.push(`[Директива @all]: ${line.slice(5).trim()}`);
      } else if (lower.startsWith(targetPrefix)) {
        layer4Parts.push(`[Персональная директива для @${agent.name}]: ${line.slice(targetPrefix.length).trim()}`);
      } else if (!line.startsWith('@')) {
        generalLines.push(line);
      }
    }
    if (generalLines.length) {
      layer4Parts.unshift(`[Общий закреп комнаты]:\n${generalLines.join('\n')}`);
    }
  }

  const sections = [
    `=== 1. РОЛЬ И ЛИЧНОСТЬ ===\n${layer1}`,
    layer2 ? `=== 2. ПРАВИЛА ФОРМАТА ===\n${layer2}` : '',
    `=== 3. КОНТЕКСТ КОМНАТЫ ===\n${layer3}`,
    layer4Parts.length ? `=== 4. ПРИОРИТЕТНЫЕ ДИРЕКТИВЫ ЗАКРЕПА ===\n${layer4Parts.join('\n')}` : ''
  ].filter(Boolean);

  return sections.join('\n\n');
}

