// ==========================================
// СТРАТЕГИЯ МАРШРУТИЗАЦИИ И ОЧЕРЕДИ (ТЗ 6.4)
// ==========================================

import { AppState } from '../core/state.js';

export const RoutingStrategy = {
  // Извлекает все @упоминания из текста
  extractMentions(text) {
    const matches = String(text || '').match(/@([a-zA-Zа-яА-ЯёЁ0-9_-]+)/g) || [];
    return matches.map(m => m.slice(1).toLowerCase());
  },

  // Возвращает активных участников комнаты строго по порядку справа
  getRoomAgents(allowedStatuses = ['active']) {
    const result = [];
    for (const part of AppState.data.room.participants) {
      if (!allowedStatuses.includes(part.status)) continue;
      const agent = AppState.data.agents.find(a => a.id === part.agentId);
      if (agent) result.push({ agent, participant: part });
    }
    return result;
  },

  // Определяет стартовую очередь при отправке сообщения Пользователем
  buildInitialQueue(userText) {
    const mentions = this.extractMentions(userText);

    // 1. Команда @all -> все со статусом [active] по порядку списка справа
    if (mentions.includes('all')) {
      return this.getRoomAgents(['active']).map(x => x.agent.id);
    }

    // 2. Прямые упоминания @Имя_ИИ -> отвечают участники со статусом [active] или [mention]
    if (mentions.length > 0) {
      const callable = this.getRoomAgents(['active', 'mention']);
      const matched = [];
      for (const m of mentions) {
        const found = callable.find(x => x.agent.name.toLowerCase() === m);
        if (found && !matched.includes(found.agent.id)) {
          matched.push(found.agent.id);
        }
      }
      if (matched.length > 0) return matched;
    }

    // 3. Обычное сообщение без @ -> выбираем наиболее компетентного из [active]
    const activeList = this.getRoomAgents(['active']);
    if (!activeList.length) return [];
    if (activeList.length === 1) return [activeList[0].agent.id];

    const bestId = this.pickBestAgentByCompetence(userText, activeList);
    return bestId ? [bestId] : [activeList[0].agent.id];
  },

  // Быстрая локальная классификация по ролям и ключевым словам (без лишнего расхода токенов)
  pickBestAgentByCompetence(text, activeList) {
    const q = String(text || '').toLowerCase();
    const keywords = q.split(/[^a-zA-Zа-яА-ЯёЁ0-9]+/).filter(w => w.length >= 4);

    let bestScore = -1;
    let bestAgentId = activeList[0].agent.id;

    for (const { agent } of activeList) {
      const role = AppState.data.prompts.find(r => r.id === agent.roleId);
      const profile = `${agent.name} ${role?.name || ''} ${role?.category || ''} ${agent.customCorePrompt || role?.corePrompt || ''}`.toLowerCase();
      let score = 0;

      for (const kw of keywords) {
        if (profile.includes(kw)) score += 2;
      }
      // Не отдаём первый ответ Судье, если есть профильные специалисты
      if (AppState.data.room.judgeId === agent.id) score -= 1;

      if (score > bestScore) {
        bestScore = score;
        bestAgentId = agent.id;
      }
    }

    return bestAgentId;
  },

  // Проверяет, вызвал ли ИИ кого-то другого через @Имя_ИИ во время своего ответа (ТЗ 6.4)
  findNextMentionedAgent(replyText, speakerAgentId) {
    const mentions = this.extractMentions(replyText);
    if (!mentions.length) return null;

    const callable = this.getRoomAgents(['active', 'mention']);
    for (const m of mentions) {
      if (m === 'all') continue;
      const found = callable.find(x => x.agent.name.toLowerCase() === m && x.agent.id !== speakerAgentId);
      if (found) return found.agent.id;
    }
    return null;
  }
};
