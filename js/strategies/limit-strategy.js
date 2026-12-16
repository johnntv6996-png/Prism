// ==========================================
// СТРАТЕГИЯ ЛИМИТОВ, ПАМЯТИ И СОВМЕСТИМОСТИ ФАЙЛОВ (ТЗ 5.1, 7.4)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';

export const LimitStrategy = {
  // Проверяет бюджет сессии и лимит выступлений агента за раунд
  canAgentSpeak(agent, roundTurnCounts) {
    const budget = agent.limits.sessionBudget || 0;
    if (budget > 0 && agent.stats.requestsUsed >= budget) {
      const part = AppState.data.room.participants.find(p => p.agentId === agent.id);
      if (part) {
        part.status = 'error';
        part.errorReason = `Исчерпан бюджет запросов (${budget})`;
        Storage.save();
        EventBus.emit('room:updated');
      }
      return { ok: false, reason: `Исчерпан бюджет запросов (${budget})` };
    }

    const turnsDone = roundTurnCounts.get(agent.id) || 0;
    const maxTurns = agent.limits.maxTurnsPerRound || 2;
    if (turnsDone >= maxTurns) {
      return { ok: false, reason: `Достигнут лимит выступлений в раунде (${maxTurns})` };
    }

    return { ok: true };
  },

  // Выдерживает индивидуальную задержку Cooldown с обратным отсчётом в UI
  async waitCooldown(agent, signal) {
    const sec = agent.limits.cooldownSec || 0;
    if (sec <= 0) return;

    const endTs = Date.now() + sec * 1000;
    AppState.session.cooldownTimers[agent.id] = endTs;
    EventBus.emit('room:cooldown-tick');

    while (Date.now() < endTs) {
      if (signal?.aborted) break;
      await new Promise(r => setTimeout(r, 250));
      EventBus.emit('room:cooldown-tick');
    }

    delete AppState.session.cooldownTimers[agent.id];
    EventBus.emit('room:cooldown-tick');
  },

  // Формирует историю сообщений с учётом изоляции памяти и совместимости файлов (ТЗ 5.1, 7.4)
  buildAgentHistoryMessages(agent, systemPrompt) {
    const room = AppState.data.room;
    const model = AppState.data.models.find(m => m.id === agent.modelId);
    const allowedExts = (model?.supportedExtensions || []).map(e => e.toLowerCase());

    let visible = room.messages.filter(m => !m.isArchived);

    // Режим изоляции памяти
    const mode = agent.limits.memoryMode || 'full';
    if (mode === 'user_only') {
      visible = visible.filter(m => m.senderType === 'user');
    } else if (mode === 'last_msg') {
      visible = visible.slice(-1);
    } else if (mode === 'window') {
      visible = visible.slice(-(agent.limits.memoryWindowN || 6));
    } else {
      visible = visible.slice(-(room.contextWindow || 20));
    }

    const apiMessages = [{ role: 'system', content: systemPrompt }];

    // Приватный контекст ЛС (если включён флаг видимости ЛС)
    if (agent.limits.includePrivateChat) {
      const priv = room.privateChats?.[agent.id]?.messages || [];
      if (priv.length) {
        const privSummary = priv
          .slice(-8)
          .map(m => `${m.authorName}: ${m.content}`)
          .join('\n');
        apiMessages.push({
          role: 'system',
          content: `=== КОНТЕКСТ ТВОЕГО ЛИЧНОГО ДИАЛОГА (1-НА-1) С ПОЛЬЗОВАТЕЛЕМ ===\n${privSummary}`
        });
      }
    }

    const skippedFilesWarnings = [];

    for (const msg of visible) {
      if (msg.senderType === 'system') continue;

      let content = msg.senderType === 'user'
        ? `[Пользователь]: ${msg.content}`
        : `[@${msg.authorName}]: ${msg.content}`;

      if (msg.files && msg.files.length > 0) {
        for (const f of msg.files) {
          const ext = (f.ext || '').toLowerCase();
          if (allowedExts.includes(ext)) {
            content += `\n\n--- ПРИКРЕПЛЁННЫЙ ФАЙЛ: ${f.name} ---\n${f.content}\n--- КОНЕЦ ФАЙЛА ---`;
          } else {
            skippedFilesWarnings.push(`Модель агента @${agent.name} не поддерживает формат ${ext} (файл ${f.name} пропущен)`);
          }
        }
      }

      const role = msg.agentId === agent.id ? 'assistant' : 'user';
      apiMessages.push({ role, content });
    }

    return { apiMessages, skippedFilesWarnings: Array.from(new Set(skippedFilesWarnings)) };
  }
};
