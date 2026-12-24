/**
 * @fileoverview Оркестратор мультиагентной очереди PRISM v1.0 (Этап P2 — ТЗ 4, 5, 6, 8).
 * Управляет явной сущностью очереди с runId и correlationId, остановкой < 100 мс через AbortController,
 * режимами Play / Pause / Step / Stop / Breakpoints / Dry-Run, Fan-out, Barrier и самоисправлением контрактов.
 * @module engine/orchestrator
 */

import {
  AGENT_STATUS,
  BUS_TYPE,
  KERNEL_STATUS,
  USER_ID
} from '../core/types.js';
import { evaluateRoutingMatrix } from '../domain/routing-matrix.js';
import { buildAgentContextPacket } from '../domain/context-builder.js';
import { validateAgentOutputContract } from '../domain/schemas.js';
import {
  calculateUsageCostUsd,
  checkExecutionLimits,
  detectStagnationLoop
} from '../domain/guardrails.js';
import { createCheckpointRecord } from './checkpoint-manager.js';
import { ExecutionTraceRecorder } from './execution-trace.js';

export class ConversationOrchestrator {
  /**
   * @param {{
   *   store: import('../core/state-store.js').StateStore,
   *   bus: import('../core/event-bus.js').TypedEventBus,
   *   networkClient: import('../adapters/network-client.js').NetworkClient,
   *   hooksRunner?: { runPreHook?: Function, runPostHook?: Function } | null,
   *   stepJitterMs?: number
   * }} deps
   */
  constructor(deps) {
    this._store = deps.store;
    this._bus = deps.bus;
    this._network = deps.networkClient;
    this._hooks = deps.hooksRunner || null;
    this._stepJitterMs = Number(deps.stepJitterMs ?? 0);

    this.trace = new ExecutionTraceRecorder();

    /** @type {{ runId: string, tasks: Array<Object>, abortController: AbortController, completedInWave: string[] } | null} */
    this._activeQueue = null;
    this._paused = false;
    this._stepPermits = 0;
    /** @type {Array<() => void>} */
    this._resumeWaiters = [];
  }

  /**
   * Отправка сообщения пользователя и запуск каскада маршрутизации.
   * @param {{
   *   text: string,
   *   bus?: string,
   *   recipientId?: string,
   *   attachments?: Array<Object>,
   *   manualTargetIds?: string[],
   *   dryRun?: boolean
   * }} input
   */
  async submitUserMessage(input) {
    const workspace = this._store.get('workspace');
    const userMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: USER_ID,
      senderName: 'Вы',
      bus: input.bus || BUS_TYPE.PUBLIC,
      recipientId: input.recipientId || null,
      text: String(input.text || '').trim(),
      attachments: Array.isArray(input.attachments) ? input.attachments : [],
      createdAt: Date.now()
    };

    const nextMessages = [...workspace.messages, userMessage];
    this._store.set('workspace.messages', nextMessages);

    // Автоматический Checkpoint перед запуском очереди (ТЗ 8)
    if (!input.dryRun) {
      const autoCp = createCheckpointRecord({
        workspace: this._store.get('workspace'),
        runtime: this._store.get('runtime'),
        auto: true
      });
      this._store.set('workspace.checkpoints', [...workspace.checkpoints, autoCp]);
    }

    const initialTargets = evaluateRoutingMatrix({
      message: userMessage,
      agents: workspace.agents,
      rules: workspace.routingRules,
      stepCount: this._store.get('runtime.stepCount') || 0,
      manualTargetIds: input.manualTargetIds || []
    });

    if (input.dryRun) {
      return this.runDryRun(initialTargets);
    }

    if (initialTargets.length === 0) {
      this._store.set('runtime.kernelStatus', KERNEL_STATUS.COMPLETED);
      return { runId: null, scheduled: [] };
    }

    return this._startQueue(initialTargets, userMessage.id);
  }

  /**
   * Холостой прогон (Dry-Run — ТЗ 4 Трек C): проверяет маршрутизацию и сборку контекста без траты токенов API.
   * @param {Array<{ agentId: string, targetBus: string, reason: string, ruleId: string }>} targets
   */
  runDryRun(targets) {
    const workspace = this._store.get('workspace');
    const studio = this._store.get('studio');

    const previewPlan = targets.map((t) => {
      const agent = workspace.agents.find((a) => a.id === t.agentId);
      if (!agent) return null;
      const packet = buildAgentContextPacket({
        agent,
        workspace,
        mode: studio.mode,
        targetBus: t.targetBus
      });
      return {
        agentId: agent.id,
        agentName: agent.name,
        targetBus: t.targetBus,
        reason: t.reason,
        ruleId: t.ruleId,
        estimatedTokens: packet.xray.usedTokens,
        xray: packet.xray
      };
    }).filter(Boolean);

    this._bus?.emit('orchestrator:dryrun', { plan: previewPlan });
    return { dryRun: true, plan: previewPlan };
  }

  /**
   * Возобновление выполнения очереди (Play).
   */
  play() {
    this._paused = false;
    this._stepPermits = 0;
    if (this._activeQueue) {
      this._store.set('runtime.kernelStatus', KERNEL_STATUS.RUNNING);
    }
    this._flushResumeWaiters();
  }

  /**
   * Пауза очереди (Pause).
   */
  pause() {
    this._paused = true;
    if (this._activeQueue) {
      this._store.set('runtime.kernelStatus', KERNEL_STATUS.PAUSED);
    }
  }

  /**
   * Выполнение ровно одного шага очереди (Step — ТЗ 5 PR-CHAT-04).
   */
  step() {
    this._paused = true;
    this._stepPermits += 1;
    if (this._activeQueue) {
      this._store.set('runtime.kernelStatus', KERNEL_STATUS.STEPPING);
    }
    this._flushResumeWaiters();
  }

  /**
   * Мгновенная остановка очереди (< 100 мс через AbortController — ТЗ 5, 14).
   */
  stop() {
    if (!this._activeQueue) {
      this._store.set('runtime.kernelStatus', KERNEL_STATUS.IDLE);
      return;
    }
    this._store.set('runtime.kernelStatus', KERNEL_STATUS.ABORTING);
    this._activeQueue.abortController.abort();
    this._activeQueue.tasks.length = 0;
    this._paused = false;
    this._stepPermits = 0;
    this._flushResumeWaiters();
    this._activeQueue = null;
    this._store.set('runtime.activeRunId', null);
    this._store.set('runtime.kernelStatus', KERNEL_STATUS.IDLE);
  }

  async _startQueue(initialTargets, initiatorMessageId) {
    // Отменяем предыдущий запуск, если он ещё активен; устаревший запрос не сможет изменить статус нового (ТЗ 5)
    if (this._activeQueue) {
      this._activeQueue.abortController.abort();
    }

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const abortController = new AbortController();

    const queueCtx = {
      runId,
      abortController,
      completedInWave: [],
      tasks: initialTargets.map((t) => ({
        ...t,
        initiatorId: initiatorMessageId,
        correlationId: `corr-${runId}-${Math.random().toString(36).slice(2, 7)}`
      }))
    };

    this._activeQueue = queueCtx;
    this._store.patch('runtime', {
      activeRunId: runId,
      kernelStatus: KERNEL_STATUS.RUNNING
    });

    try {
      while (queueCtx.tasks.length > 0) {
        if (abortController.signal.aborted || this._activeQueue?.runId !== runId) {
          break;
        }

        // Проверка режима Breakpoints или ручной паузы
        const breakpointsOn = Boolean(this._store.get('workspace.breakpoints'));
        if (breakpointsOn && this._stepPermits === 0) {
          this._paused = true;
          this._store.set('runtime.kernelStatus', KERNEL_STATUS.PAUSED);
        }

        if (this._paused) {
          if (this._stepPermits > 0) {
            this._stepPermits -= 1;
            this._store.set('runtime.kernelStatus', KERNEL_STATUS.STEPPING);
          } else {
            await this._waitForResume(abortController.signal);
            if (abortController.signal.aborted || this._activeQueue?.runId !== runId) break;
          }
        }

        const workspace = this._store.get('workspace');
        const runtime = this._store.get('runtime');

        // Проверка лимитов шагов/токенов/стоимости (ТЗ 8)
        const limitCheck = checkExecutionLimits({
          stepCount: runtime.stepCount,
          maxAutoSteps: workspace.maxAutoSteps,
          totalTokens: runtime.totalTokens,
          estimatedCostUsd: runtime.estimatedCostUsd
        });

        if (!limitCheck.allowed) {
          this._store.set('runtime.kernelStatus', KERNEL_STATUS.HALTED);
          this._bus?.emit('orchestrator:halted', { runId, reason: limitCheck.reason });
          break;
        }

        // Проверка детектора зацикливания (Stagnation Guard — ТЗ 8)
        const recentAgentMsgs = workspace.messages.filter((m) => m.senderId !== USER_ID);
        const stagnation = detectStagnationLoop(recentAgentMsgs);
        if (stagnation.stagnated) {
          this._paused = true;
          this._store.set('runtime.kernelStatus', KERNEL_STATUS.PAUSED);
          this._bus?.emit('orchestrator:stagnation', { runId, ...stagnation });
          await this._waitForResume(abortController.signal);
          if (abortController.signal.aborted || this._activeQueue?.runId !== runId) break;
        }

        const task = queueCtx.tasks.shift();
        await this._executeSingleTask(queueCtx, task);

        if (this._stepJitterMs > 0 && queueCtx.tasks.length > 0 && !abortController.signal.aborted) {
          await new Promise((r) => setTimeout(r, this._stepJitterMs));
        }
      }

      if (this._activeQueue?.runId === runId && !abortController.signal.aborted) {
        const curStatus = this._store.get('runtime.kernelStatus');
        if (curStatus !== KERNEL_STATUS.HALTED) {
          this._store.set('runtime.kernelStatus', KERNEL_STATUS.COMPLETED);
        }
      }
    } finally {
      if (this._activeQueue?.runId === runId) {
        this._activeQueue = null;
        this._store.set('runtime.activeRunId', null);
      }
    }

    return { runId };
  }

  async _executeSingleTask(queueCtx, task) {
    const { runId, abortController } = queueCtx;
    const workspace = this._store.get('workspace');
    const studio = this._store.get('studio');
    const agent = workspace.agents.find((a) => a.id === task.agentId);
    if (!agent) return;

    const provider =
      studio.providers.find((p) => p.id === agent.providerId) || { id: 'mock', protocol: 'mock' };

    const spanId = this.trace.startSpan({
      runId,
      correlationId: task.correlationId,
      agentId: agent.id,
      agentName: agent.name,
      initiatorId: task.initiatorId,
      ruleId: task.ruleId,
      reason: task.reason,
      targetBus: task.targetBus
    });

    this._setAgentStatus(agent.id, AGENT_STATUS.PREPARING_CONTEXT);

    const packet = buildAgentContextPacket({
      agent,
      workspace,
      mode: studio.mode,
      targetBus: task.targetBus
    });

    // Создаём заготовку сообщения для инкрементального стриминга в ленту (ТЗ 5 PR-CHAT-05)
    const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const draftMessage = {
      id: msgId,
      senderId: agent.id,
      senderName: agent.name,
      bus: task.targetBus,
      text: '',
      streaming: true,
      createdAt: Date.now()
    };

    this._store.set('workspace.messages', [...this._store.get('workspace.messages'), draftMessage]);
    this._setAgentStatus(agent.id, AGENT_STATUS.STREAMING);

    try {
      let result = await this._network.streamCompletion({
        provider,
        agent,
        systemPrompt: packet.systemPrompt,
        messages: packet.messages,
        signal: abortController.signal,
        correlationId: task.correlationId,
        onChunk: (delta) => {
          if (this._activeQueue?.runId !== runId) return;
          this._appendMessageChunk(msgId, delta);
        }
      });

      // Изоляция устаревшего запроса (ТЗ 5)
      if (this._activeQueue?.runId !== runId || abortController.signal.aborted) {
        return;
      }

      this._setAgentStatus(agent.id, AGENT_STATUS.POST_PROCESSING);

      // Проверка выходного контракта и 1 автозапрос на самоисправление при нарушении (ТЗ 6)
      const contractCheck = validateAgentOutputContract(result.text, agent.outputContract);
      if (!contractCheck.valid && agent.outputContract?.autoRepair) {
        const repairMessages = [
          ...packet.messages,
          { role: 'assistant', text: result.text },
          {
            role: 'user',
            text: `Нарушен контракт формата ответа (${contractCheck.reason}). Исправь ответ строго в требуемом формате.`
          }
        ];
        result = await this._network.streamCompletion({
          provider,
          agent,
          systemPrompt: packet.systemPrompt,
          messages: repairMessages,
          signal: abortController.signal,
          correlationId: `${task.correlationId}-repair`
        });
      }

      // Обработка служебного тега <memory_write key="...">value</memory_write> (ТЗ 8)
      const cleanedText = this._extractAndApplyMemoryWrites(result.text);

      // Пользовательский Post-Hook в изолированном Web Worker (если подключён)
      const finalText =
        typeof this._hooks?.runPostHook === 'function'
          ? await this._hooks.runPostHook(agent.id, cleanedText)
          : cleanedText;

      this._finalizeMessage(msgId, finalText);
      this._setAgentStatus(agent.id, AGENT_STATUS.DONE);

      // Уменьшаем счётчики TTL Pins и обновляем телеметрию шага
      this._decrementTtlPins();
      const addedTokens = (result.usage?.inputTokens || 0) + (result.usage?.outputTokens || 0);
      const addedCost = calculateUsageCostUsd(result.usage || {}, provider.pricing);

      this._store.patch('runtime', {
        stepCount: (this._store.get('runtime.stepCount') || 0) + 1,
        totalTokens: (this._store.get('runtime.totalTokens') || 0) + addedTokens,
        estimatedCostUsd: Number(((this._store.get('runtime.estimatedCostUsd') || 0) + addedCost).toFixed(6))
      });

      this.trace.finishSpan(spanId, { status: 'done', usage: result.usage });
      this._store.set('runtime.executionTrace', this.trace.list());

      queueCtx.completedInWave.push(agent.id);

      // Оценка следующих правил матрицы маршрутизации (цепочки, Fan-out, Barrier)
      const producedMsg = this._store.get('workspace.messages').find((m) => m.id === msgId);
      if (producedMsg) {
        const nextTargets = evaluateRoutingMatrix({
          message: producedMsg,
          agents: this._store.get('workspace.agents'),
          rules: this._store.get('workspace.routingRules'),
          stepCount: this._store.get('runtime.stepCount'),
          completedInWave: queueCtx.completedInWave
        });

        for (const nt of nextTargets) {
          queueCtx.tasks.push({
            ...nt,
            initiatorId: msgId,
            correlationId: `corr-${runId}-${Math.random().toString(36).slice(2, 7)}`
          });
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || abortController.signal.aborted) {
        this._finalizeMessage(msgId, null, true);
        this._setAgentStatus(agent.id, AGENT_STATUS.STANDBY);
        this.trace.finishSpan(spanId, { status: 'aborted' });
        this._store.set('runtime.executionTrace', this.trace.list());
        return;
      }

      this._finalizeMessage(msgId, `[Ошибка узла ${agent.name}]: ${err.message}`, true);
      this._setAgentStatus(agent.id, AGENT_STATUS.ERROR);
      this.trace.finishSpan(spanId, { status: 'error', error: err.message });
      this._store.set('runtime.executionTrace', this.trace.list());

      // Политика продолжения при ошибке на уровне комнаты (ТЗ 5)
      if (workspace.errorPolicy === 'halt') {
        queueCtx.tasks.length = 0;
        this._store.set('runtime.kernelStatus', KERNEL_STATUS.HALTED);
      }
    }
  }

  _extractAndApplyMemoryWrites(text) {
    let output = String(text || '');
    const regex = /<memory_write\s+key=["']([^"']+)["']\s*>([\s\S]*?)<\/memory_write>/gi;
    const currentMemory = { ...(this._store.get('workspace.memoryBank') || {}) };
    let changed = false;

    output = output.replace(regex, (_, key, val) => {
      currentMemory[key.trim()] = val.trim();
      changed = true;
      return '';
    });

    if (changed) {
      this._store.set('workspace.memoryBank', currentMemory);
    }
    return output.trim();
  }

  _decrementTtlPins() {
    const pins = this._store.get('workspace.ttlPins') || [];
    if (pins.length === 0) return;
    const updated = pins
      .map((p) => ({ ...p, remainingSteps: (p.remainingSteps ?? 1) - 1 }))
      .filter((p) => p.remainingSteps > 0);
    this._store.set('workspace.ttlPins', updated);
  }

  _setAgentStatus(agentId, status) {
    const map = { ...(this._store.get('runtime.agentStatuses') || {}), [agentId]: status };
    this._store.set('runtime.agentStatuses', map);
  }

  _appendMessageChunk(msgId, delta) {
    const msgs = this._store.get('workspace.messages');
    const idx = msgs.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const next = [...msgs];
    next[idx] = { ...next[idx], text: `${next[idx].text}${delta}` };
    this._store.set('workspace.messages', next);
  }

  _finalizeMessage(msgId, finalText, aborted = false) {
    const msgs = this._store.get('workspace.messages');
    const idx = msgs.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const next = [...msgs];
    next[idx] = {
      ...next[idx],
      text: finalText !== null ? finalText : next[idx].text,
      streaming: false,
      aborted: Boolean(aborted)
    };
    this._store.set('workspace.messages', next);
  }

  _waitForResume(signal) {
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const done = () => {
        signal?.removeEventListener('abort', done);
        resolve();
      };
      this._resumeWaiters.push(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

  _flushResumeWaiters() {
    while (this._resumeWaiters.length > 0) {
      const fn = this._resumeWaiters.shift();
      fn?.();
    }
  }
}
