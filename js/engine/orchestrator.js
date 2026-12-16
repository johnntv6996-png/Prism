// ==========================================
// ДИРИЖЁР ДИАЛОГОВ, СУДЬЯ И СЖАТИЕ ИСТОРИИ (ТЗ 6, 7.3)
// ==========================================

import { EventBus } from '../core/event-bus.js';
import { AppState } from '../core/state.js';
import { Storage } from '../core/storage.js';
import { createMessage } from '../entities/message.js';
import { buildAgentSystemPrompt } from '../entities/agent.js';
import { OpenAIAdapter } from '../adapters/openai-adapter.js';
import { RoutingStrategy } from '../strategies/routing-strategy.js';
import { LimitStrategy } from '../strategies/limit-strategy.js';

const CONSENSUS_TAG = '[CONSENSUS_REACHED]';

class OrchestratorEngine {
  constructor() {
    this._abortController = null;
    this._queue = [];
    this._roundTurnCounts = new Map();
    this._totalStepsInRound = 0;
  }

  // Абсолютный приоритет человека: мгновенный СТОП (ТЗ 6.6)
  abort() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    this._queue = [];
    AppState.session.isGenerating = false;
    AppState.setSpeaking(null);
    EventBus.emit('room:status', { text: 'Остановлено пользователем', busy: false });
  }

  // Отправка сообщения от Пользователя (в Общую комнату или в ЛС)
  async handleUserMessage(text, files = []) {
    const cleanText = String(text || '').trim();
    if (!cleanText && !files.length) return;

    // Если шёл авто-цикл — прерываем его, приоритет у человека
    if (AppState.session.isGenerating) {
      this.abort();
    }

    AppState.setPause(false, '');
    const tab = AppState.session.activeTab;

    const userMsg = createMessage({
      senderType: 'user',
      authorName: 'Пользователь',
      content: cleanText || '(Прикреплены файлы)',
      files
    });

    if (tab !== 'room') {
      // Режим личного чата 1-на-1 (ТЗ 6.7)
      await this.handlePrivateMessage(tab, userMsg);
      return;
    }

    // Общая комната
    AppState.data.room.messages.push(userMsg);
    Storage.save();
    EventBus.emit('room:messages-changed');

    this._roundTurnCounts.clear();
    this._totalStepsInRound = 0;
    this._queue = RoutingStrategy.buildInitialQueue(cleanText);

    if (!this._queue.length) {
      EventBus.emit('toast', { text: 'В комнате нет активных ИИ-участников', type: 'info' });
      return;
    }

    await this.runQueueLoop();
  }

  // Продолжить раунд после паузы (кнопка на плашке паузы — ТЗ 6.5)
  async continueRound() {
    AppState.setPause(false, '');
    this._roundTurnCounts.clear();
    this._totalStepsInRound = 0;
    this._queue = RoutingStrategy.getRoomAgents(['active']).map(x => x.agent.id);
    if (!this._queue.length) return;
    await this.runQueueLoop();
  }

  // Основной цикл очереди общей комнаты
  async runQueueLoop() {
    this._abortController = new AbortController();
    const signal = this._abortController.signal;
    AppState.session.isGenerating = true;

    const maxSteps = AppState.data.room.maxAutoSteps || 6;

    try {
      while (this._queue.length > 0) {
        if (signal.aborted) break;

        if (this._totalStepsInRound >= maxSteps) {
          AppState.setPause(true, `Достигнут лимит ходов в одном авто-раунде (${maxSteps})`);
          break;
        }

        const nextAgentId = this._queue.shift();
        const agent = AppState.data.agents.find(a => a.id === nextAgentId);
        const part = AppState.data.room.participants.find(p => p.agentId === nextAgentId);
        if (!agent || !part || part.status === 'muted' || part.status === 'error') continue;

        const limitCheck = LimitStrategy.canAgentSpeak(agent, this._roundTurnCounts);
        if (!limitCheck.ok) continue;

        // Выдерживаем индивидуальный Cooldown
        await LimitStrategy.waitCooldown(agent, signal);
        if (signal.aborted) break;

        const replyText = await this.executeAgentTurn(agent, signal);
        if (signal.aborted || replyText === null) break;

        this._totalStepsInRound++;
        this._roundTurnCounts.set(agent.id, (this._roundTurnCounts.get(agent.id) || 0) + 1);

        // Проверяем стоп-тег Судьи (ТЗ 6.5)
        const isJudge = AppState.data.room.judgeId === agent.id;
        if (isJudge && replyText.includes(CONSENSUS_TAG)) {
          AppState.setPause(true, `Судья @${agent.name} зафиксировал консенсус и передал слово вам`);
          break;
        }

        // Проверяем перехват слова через прямое @Имя_ИИ (ТЗ 6.4)
        const mentionedId = RoutingStrategy.findNextMentionedAgent(replyText, agent.id);
        if (mentionedId) {
          this._queue = this._queue.filter(id => id !== mentionedId);
          this._queue.unshift(mentionedId);
        }
      }

      // Если очередь пуста, авто-раунд завершился и Судья — Пользователь
      if (!signal.aborted && !AppState.session.roundPaused && this._totalStepsInRound > 0) {
        if (AppState.data.room.judgeId === 'user') {
          AppState.setPause(true, 'Круг завершён. Вы — Судья комнаты: выберите дальнейшее действие');
        }
      }
    } finally {
      AppState.session.isGenerating = false;
      AppState.setSpeaking(null);
      EventBus.emit('room:status', { text: 'Готов к работе', busy: false });
    }
  }
  // Выполнение одного хода конкретного Агента в общей комнате
  async executeAgentTurn(agent, signal) {
    const role = AppState.data.prompts.find(r => r.id === agent.roleId);
    const isJudge = AppState.data.room.judgeId === agent.id;

    AppState.setSpeaking(agent.id);
    EventBus.emit('room:status', { text: `Печатает @${agent.name}...`, busy: true });

    const sysPrompt = buildAgentSystemPrompt(agent, {
      roles: AppState.data.prompts,
      roomParticipants: AppState.data.room.participants,
      allAgents: AppState.data.agents,
      judgeId: AppState.data.room.judgeId,
      smartPin: AppState.data.room.smartPin
    });

    const { apiMessages, skippedFilesWarnings } = LimitStrategy.buildAgentHistoryMessages(agent, sysPrompt);
    for (const warn of skippedFilesWarnings) {
      EventBus.emit('toast', { text: warn, type: 'info' });
    }

    const msg = createMessage({
      senderType: 'agent',
      agentId: agent.id,
      authorName: agent.name,
      roleName: role?.name || 'Участник',
      isJudge,
      content: ''
    });

    AppState.data.room.messages.push(msg);
    EventBus.emit('room:messages-changed');

    try {
      const result = await OpenAIAdapter.completeWithFallback({
        primaryModelId: agent.modelId,
        fallbackModelId: agent.fallbackModelId,
        messages: apiMessages,
        maxTokens: agent.limits.maxTokens,
        signal,
        onFallback: (errReason, fbTitle) => {
          EventBus.emit('toast', {
            text: `@${agent.name}: сбой основной модели (${errReason}), переключение на Fallback (${fbTitle})`,
            type: 'info'
          });
        },
        onDelta: (partialText) => {
          msg.content = partialText.replace(CONSENSUS_TAG, '').trim();
          EventBus.emit('room:message-streaming', msg);
        }
      });

      const rawText = result.text;
      msg.content = rawText.replace(CONSENSUS_TAG, '').trim();
      msg.tokensEstimate = Math.ceil((JSON.stringify(apiMessages).length + rawText.length) / 3.5);

      agent.stats.requestsUsed += 1;
      agent.stats.tokensUsed += msg.tokensEstimate;

      Storage.save();
      EventBus.emit('room:messages-changed');
      EventBus.emit('room:updated');
      return rawText;
    } catch (err) {
      if (signal.aborted) {
        if (!msg.content) {
          AppState.data.room.messages = AppState.data.room.messages.filter(m => m.id !== msg.id);
        }
        Storage.save();
        EventBus.emit('room:messages-changed');
        return null;
      }

      msg.content = `⚠️ Ошибка генерации: ${err.message}`;
      const part = AppState.data.room.participants.find(p => p.agentId === agent.id);
      if (part) {
        part.status = 'error';
        part.errorReason = err.message;
      }
      Storage.save();
      EventBus.emit('room:messages-changed');
      EventBus.emit('room:updated');
      EventBus.emit('toast', { text: `Ошибка @${agent.name}: ${err.message}`, type: 'error' });
      return null;
    }
  }

  // Личный диалог 1-на-1 с Агентом (ТЗ 6.7)
  async handlePrivateMessage(agentId, userMsg) {
    const agent = AppState.data.agents.find(a => a.id === agentId);
    if (!agent) return;

    if (!AppState.data.room.privateChats[agentId]) {
      AppState.data.room.privateChats[agentId] = { open: true, messages: [] };
    }
    const chat = AppState.data.room.privateChats[agentId];
    chat.open = true;
    chat.messages.push(userMsg);
    Storage.save();
    EventBus.emit('room:messages-changed');

    this._abortController = new AbortController();
    const signal = this._abortController.signal;
    AppState.session.isGenerating = true;
    AppState.setSpeaking(agent.id);
    EventBus.emit('room:status', { text: `ЛС: печатает @${agent.name}...`, busy: true });

    const role = AppState.data.prompts.find(r => r.id === agent.roleId);
    const sysPrompt = buildAgentSystemPrompt(agent, {
      roles: AppState.data.prompts,
      roomParticipants: AppState.data.room.participants,
      allAgents: AppState.data.agents,
      judgeId: AppState.data.room.judgeId,
      smartPin: AppState.data.room.smartPin
    }) + '\n\nСейчас ты общаешься с Пользователем в ЛИЧНОМ ЧАТЕ (1-на-1). Другие ИИ эту переписку не видят.';

    const history = chat.messages.slice(-16).map(m => {
      let text = m.content;
      if (m.files?.length) {
        text += '\n' + m.files.map(f => `--- Файл ${f.name} ---\n${f.content}`).join('\n');
      }
      return { role: m.senderType === 'user' ? 'user' : 'assistant', content: text };
    });

    const replyMsg = createMessage({
      senderType: 'agent',
      agentId: agent.id,
      authorName: agent.name,
      roleName: role?.name || 'Лично',
      content: ''
    });
    chat.messages.push(replyMsg);
    EventBus.emit('room:messages-changed');

    try {
      const res = await OpenAIAdapter.completeWithFallback({
        primaryModelId: agent.modelId,
        fallbackModelId: agent.fallbackModelId,
        messages: [{ role: 'system', content: sysPrompt }, ...history],
        maxTokens: agent.limits.maxTokens,
        signal,
        onDelta: (partial) => {
          replyMsg.content = partial;
          EventBus.emit('room:message-streaming', replyMsg);
        }
      });

      replyMsg.content = res.text;
      replyMsg.tokensEstimate = Math.ceil(res.text.length / 3.5);
      agent.stats.requestsUsed += 1;
      agent.stats.tokensUsed += replyMsg.tokensEstimate;
      Storage.save();
      EventBus.emit('room:messages-changed');
      EventBus.emit('room:updated');
    } catch (err) {
      if (!signal.aborted) {
        replyMsg.content = `⚠️ Ошибка: ${err.message}`;
        Storage.save();
        EventBus.emit('room:messages-changed');
      }
    } finally {
      AppState.session.isGenerating = false;
      AppState.setSpeaking(null);
      EventBus.emit('room:status', { text: 'Готов к работе', busy: false });
    }
  }

  // Перегенерация конкретного ответа ИИ в ленте (ТЗ 8.2)
  async regenerateMessage(messageId) {
    if (AppState.session.isGenerating) return;
    const tab = AppState.session.activeTab;
    const list = tab === 'room'
      ? AppState.data.room.messages
      : (AppState.data.room.privateChats[tab]?.messages || []);

    const idx = list.findIndex(m => m.id === messageId);
    if (idx < 0) return;
    const target = list[idx];
    if (target.senderType !== 'agent' || !target.agentId) return;

    // Удаляем старый ответ и все сообщения после него
    list.splice(idx);
    Storage.save();
    EventBus.emit('room:messages-changed');

    if (tab === 'room') {
      this._abortController = new AbortController();
      AppState.session.isGenerating = true;
      const agent = AppState.data.agents.find(a => a.id === target.agentId);
      if (agent) await this.executeAgentTurn(agent, this._abortController.signal);
      AppState.session.isGenerating = false;
      AppState.setSpeaking(null);
      EventBus.emit('room:status', { text: 'Готов к работе', busy: false });
    } else {
      const lastUser = [...list].reverse().find(m => m.senderType === 'user');
      if (lastUser) {
        list.pop();
        await this.handlePrivateMessage(tab, lastUser);
      }
    }
  }

  // Сжатие истории комнаты через суммаризацию (ТЗ 7.3)
  async summarizeHistory() {
    if (AppState.session.isGenerating) return;
    const activeMsgs = AppState.data.room.messages.filter(m => !m.isArchived && m.senderType !== 'system');
    if (activeMsgs.length < 4) {
      EventBus.emit('toast', { text: 'Для сжатия нужно минимум 4 сообщения в комнате', type: 'info' });
      return;
    }

    // Берём Судью-ИИ или первого активного агента
    const judgeAgent = AppState.data.agents.find(a => a.id === AppState.data.room.judgeId);
    const summarizer = judgeAgent || RoutingStrategy.getRoomAgents(['active', 'mention'])[0]?.agent;
    if (!summarizer) {
      EventBus.emit('toast', { text: 'Добавьте хотя бы одного ИИ в комнату для суммаризации', type: 'error' });
      return;
    }

    this._abortController = new AbortController();
    AppState.session.isGenerating = true;
    EventBus.emit('room:status', { text: `🗜 Сжатие истории через @${summarizer.name}...`, busy: true });

    try {
      const dump = activeMsgs.map(m => `${m.authorName}: ${m.content}`).join('\n\n');
      const res = await OpenAIAdapter.completeWithFallback({
        primaryModelId: summarizer.modelId,
        fallbackModelId: summarizer.fallbackModelId,
        signal: this._abortController.signal,
        messages: [
          {
            role: 'system',
            content: 'Сожми приведённую переписку в краткое, ёмкое резюме достигнутого прогресса, ключевых решений и открытых вопросов (до 200 слов).'
          },
          { role: 'user', content: dump }
        ]
      });

      // Помечаем старые сообщения архивными и добавляем сводку
      for (const m of activeMsgs) m.isArchived = true;

      const summaryMsg = createMessage({
        senderType: 'system',
        authorName: 'Сжатая сводка',
        content: `🗜 **Краткое резюме предыдущего этапа (составил @${summarizer.name}):**\n${res.text}`
      });
      AppState.data.room.messages.push(summaryMsg);
      Storage.save();
      EventBus.emit('room:messages-changed');
      EventBus.emit('toast', { text: 'История сжата в компактную сводку', type: 'success' });
    } catch (err) {
      EventBus.emit('toast', { text: `Ошибка сжатия: ${err.message}`, type: 'error' });
    } finally {
      AppState.session.isGenerating = false;
      EventBus.emit('room:status', { text: 'Готов к работе', busy: false });
    }
  }
}

export const Orchestrator = new OrchestratorEngine();
