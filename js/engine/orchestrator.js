/**
 * @fileoverview Мультиагентный оркестратор PRISM (ТЗ 4, 5, 6, 8, 14):
 * - Явная очередь (runId, correlationId), запрет единого флага isGenerating
 * - Остановка по Stop < 100 мс через AbortController
 * - Режимы Play / Pause / Step / Stop / Breakpoints / Dry-Run
 * - Параллельный веер (Fan-out) и барьерная синхронизация (Join/Barrier)
 * - Исполнение Pre/Post-хуков в Web Worker и фоновые задержки через queue-scheduler worker
 * - Разделение реальных и оценочных счётчиков токенов и стоимости
 * @module engine/orchestrator
 */

import { AGENT_STATUS, BUS_TYPE, CORE_EVENTS, KERNEL_STATUS, USER_ID } from '../core/types.js';
import { resolveNextTargets } from '../domain/routing-matrix.js';
import { buildContextPackage } from '../domain/context-builder.js';
import { validateAgentOutputContract } from '../domain/schemas.js';
import { checkExecutionLimits, detectStagnation, estimateSessionCostUsd } from '../domain/guardrails.js';
import { ExecutionTraceRecorder } from './execution-trace.js';
import { createCheckpointRecord, rewindWorkspace, branchWorkspace } from './checkpoint-manager.js';

export class ConversationOrchestrator {
  constructor(options) {
    this._bus = options.bus;
    this._store = options.store;
    this._networkClient = options.networkClient;
    this._workspaceRepo = options.workspaceRepo || null;
    this._hooksRunner = options.hooksRunner || options.runHookInWorker || null;
    this._delayFn = options.delayFn || null;
    this._stepJitterMs = Number(options.stepJitterMs ?? 0);
    this._trace = new ExecutionTraceRecorder();

    this._activeRunId = null;
    this._abortController = null;
    this._pauseGate = null;
    this._stepBudget = 0;
  }

  get trace() {
    return this._trace;
  }

  get activeRunId() {
    return this._activeRunId;
  }

  _syncKernelStatus(status) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', {
      ...rt,
      kernelStatus: status,
      coreStatus: status
    });
  }

  setBreakpoints(enabled) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', {
      ...rt,
      breakpointsEnabled: Boolean(enabled),
      breakpoints: Boolean(enabled)
    });
  }

  async submitUserMessage(input) {
    const workspace = this._store.get('workspace');
    if (!workspace) {
      throw new Error('Активная комната (workspace) не загружена.');
    }

    const messageText = typeof input === 'string' ? input : String(input?.text ?? input?.content ?? '');
    const attachments = Array.isArray(input?.attachments) ? input.attachments : [];
    const dryRun = Boolean(input?.dryRun);
    const manualTriggerRuleId = input?.manualTriggerRuleId || null;

    if (!messageText.trim() && attachments.length === 0 && !manualTriggerRuleId) {
      return null;
    }

    const now = Date.now();
    const userMessage = {
      id: `msg-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: USER_ID,
      senderType: USER_ID,
      senderName: 'Владелец студии',
      bus: BUS_TYPE.PUBLIC,
      text: messageText,
      content: messageText,
      attachments,
      createdAt: now,
      timestamp: now
    };

    if (dryRun) {
      return this.runDrySimulation(workspace, userMessage, manualTriggerRuleId);
    }

    if (this._activeRunId) {
      this.stop();
    }

    const autoSnapshot = createCheckpointRecord(workspace, `Перед запросом (${workspace.messages.length + 1})`);
    const checkpoints = [...(this._store.get('checkpoints') || []), autoSnapshot].slice(-20);
    this._store.set('checkpoints', checkpoints);

    workspace.messages.push(userMessage);
    this._decrementTtlPins(workspace);
    await this._persistWorkspace(workspace);

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this._activeRunId = runId;
    this._abortController = new AbortController();
    this._stepBudget = 0;

    // Сброс счётчика шагов текущего запуска (D-09) и инициализация явной очереди
    this._store.set('runtime', {
      ...(this._store.get('runtime') || {}),
      runId,
      kernelStatus: KERNEL_STATUS.RUNNING,
      coreStatus: KERNEL_STATUS.RUNNING,
      stepCount: 0,
      queueTasks: [],
      sessionUsage: this._store.get('runtime')?.sessionUsage || {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedTokens: 0,
        actualTokens: 0,
        costUsd: 0
      }
    });

    this._bus?.emit(CORE_EVENTS.QUEUE_STARTED, { runId, workspaceId: workspace.id });

    try {
      await this._executeQueueLoop(runId, workspace, userMessage, manualTriggerRuleId);
    } finally {
      if (this._activeRunId === runId) {
        this._activeRunId = null;
        this._abortController = null;
      }
    }

    return runId;
  }

  runDrySimulation(workspace, userMessage, manualTriggerRuleId = null) {
    const targets = resolveNextTargets({
      message: userMessage,
      agents: workspace.agents,
      rules: workspace.routingRules,
      stepNumber: 1,
      manualTriggerRuleId
    });

    const plan = targets.map((t) => {
      const agent = workspace.agents.find((a) => a.id === t.agentId);
      const pkg = buildContextPackage({
        agent,
        workspace: { ...workspace, messages: [...workspace.messages, userMessage] },
        userInput: userMessage.text,
        lastAgentOutput: ''
      });
      return {
        agentId: agent.id,
        agentName: agent.name,
        ruleId: t.ruleId,
        reason: t.reason,
        targetBus: t.targetBus,
        estimatedTokens: pkg.xray.usedTokens,
        xray: pkg.xray
      };
    });

    this._bus?.emit('orchestrator:dryrun', { plan });
    return { dryRun: true, plan };
  }

  play() {
    const rt = this._store.get('runtime') || {};
    if (rt.kernelStatus === KERNEL_STATUS.PAUSED) {
      this._stepBudget = 0;
      this._syncKernelStatus(KERNEL_STATUS.RUNNING);
      this._releasePauseGate();
    }
  }

  pause() {
    const rt = this._store.get('runtime') || {};
    if ([KERNEL_STATUS.RUNNING, KERNEL_STATUS.STEPPING].includes(rt.kernelStatus)) {
      this._syncKernelStatus(KERNEL_STATUS.PAUSED);
      this._bus?.emit(CORE_EVENTS.QUEUE_PAUSED, { runId: this._activeRunId });
    }
  }

  step() {
    const rt = this._store.get('runtime') || {};
    if (rt.kernelStatus === KERNEL_STATUS.PAUSED) {
      this._stepBudget = 1;
      this._syncKernelStatus(KERNEL_STATUS.STEPPING);
      this._releasePauseGate();
    }
  }

  stop() {
    const runId = this._activeRunId;
    if (this._abortController) {
      this._syncKernelStatus(KERNEL_STATUS.ABORTING);
      this._abortController.abort();
    }
    this._releasePauseGate();
    this._activeRunId = null;

    const rt = this._store.get('runtime') || {};
    const agentStatuses = { ...(rt.agentStatuses || {}) };
    for (const key of Object.keys(agentStatuses)) {
      agentStatuses[key] = AGENT_STATUS.STANDBY;
    }

    this._store.set('runtime', {
      ...rt,
      runId: null,
      kernelStatus: KERNEL_STATUS.IDLE,
      coreStatus: KERNEL_STATUS.IDLE,
      agentStatuses
    });

    this._bus?.emit(CORE_EVENTS.QUEUE_ABORTED, { runId });
  }

  async rewindToMessage(messageId) {
    const workspace = this._store.get('workspace');
    if (!workspace) return null;
    if (this._activeRunId) this.stop();

    const { workspace: nextWs, autoCheckpoint } = rewindWorkspace(workspace, messageId);
    const checkpoints = [...(this._store.get('checkpoints') || []), autoCheckpoint].slice(-20);
    this._store.set('checkpoints', checkpoints);
    await this._persistWorkspace(nextWs);
    return nextWs;
  }

  async branchFromMessage(messageId, newName) {
    const workspace = this._store.get('workspace');
    if (!workspace) return null;
    const branched = branchWorkspace(workspace, messageId, newName);
    if (this._workspaceRepo) {
      await this._workspaceRepo.save(branched);
    }
    await this._persistWorkspace(branched);
    return branched;
  }

  async _executeQueueLoop(runId, workspace, initialMessage, manualTriggerRuleId) {
    const signal = this._abortController.signal;
    const completedInTurn = [];
    const recentAgentReplies = [];
    let lastAgentOutput = '';
    let localStepCount = 0;

    const initialTargets = resolveNextTargets({
      message: initialMessage,
      agents: workspace.agents,
      rules: workspace.routingRules,
      stepNumber: 1,
      completedAgentIdsInTurn: completedInTurn,
      manualTriggerRuleId
    });

    const queue = [...initialTargets];
    this._updateQueueTasks(queue);

    while (queue.length > 0) {
      if (signal.aborted || this._activeRunId !== runId) {
        return;
      }

      const rt = this._store.get('runtime') || {};
      const sessionUsage = rt.sessionUsage || { totalTokens: 0, costUsd: 0 };

      const limitCheck = checkExecutionLimits({
        stepCount: localStepCount,
        maxAutoSteps: workspace.limits?.maxAutoSteps ?? 8,
        totalTokens: sessionUsage.totalTokens,
        maxSessionTokens: workspace.limits?.maxSessionTokens,
        totalCostUsd: sessionUsage.costUsd,
        maxSessionCostUsd: workspace.limits?.maxSessionCostUsd
      });

      if (limitCheck.exceeded) {
        this._haltQueue(runId, limitCheck.reason);
        return;
      }

      const stagnationCheck = detectStagnation(
        recentAgentReplies,
        workspace.limits?.stagnationWindow ?? 3
      );
      if (stagnationCheck.stagnated) {
        this._syncKernelStatus(KERNEL_STATUS.PAUSED);
        this._bus?.emit(CORE_EVENTS.QUEUE_PAUSED, { runId, reason: stagnationCheck.reason });
        await this._waitWhilePaused(signal);
        if (signal.aborted || this._activeRunId !== runId) return;
      }

      if (rt.breakpointsEnabled || rt.kernelStatus === KERNEL_STATUS.PAUSED) {
        if (this._stepBudget > 0) {
          this._stepBudget -= 1;
        } else {
          this._syncKernelStatus(KERNEL_STATUS.PAUSED);
          this._bus?.emit(CORE_EVENTS.QUEUE_PAUSED, { runId, reason: 'Breakpoint' });
          await this._waitWhilePaused(signal);
          if (signal.aborted || this._activeRunId !== runId) return;
        }
      }

      // Проверяем, можно ли объединить последовательные задачи в параллельный веер (Fan-out)
      const batch = [queue.shift()];
      while (queue.length > 0 && queue[0].ruleId === batch[0].ruleId) {
        batch.push(queue.shift());
      }
      this._updateQueueTasks(queue);

      const batchResults = await Promise.all(
        batch.map(async (task) => {
          localStepCount += 1;
          const stepNumber = localStepCount;
          this._store.set('runtime', {
            ...(this._store.get('runtime') || {}),
            stepCount: localStepCount
          });

          const res = await this._runSingleAgentStep({
            runId,
            workspace,
            task,
            stepNumber,
            userInput: initialMessage.text,
            lastAgentOutput,
            signal
          });
          return { task, res };
        })
      );

      for (const { task, res } of batchResults) {
        if (signal.aborted || this._activeRunId !== runId) return;

        if (!res.ok) {
          if (workspace.limits?.errorPolicy === 'continue') {
            continue;
          }
          this._haltQueue(runId, res.error);
          return;
        }

        completedInTurn.push(task.agentId);
        lastAgentOutput = res.message.text;
        recentAgentReplies.push(res.message.text);

        const nextTargets = resolveNextTargets({
          message: res.message,
          agents: workspace.agents,
          rules: workspace.routingRules,
          stepNumber: localStepCount + 1,
          completedAgentIdsInTurn: completedInTurn
        });

        for (const next of nextTargets) {
          if (!queue.some((q) => q.agentId === next.agentId && q.ruleId === next.ruleId)) {
            queue.push(next);
          }
        }
        this._updateQueueTasks(queue);

        if (queue.length > 0 && this._stepJitterMs > 0) {
          await this._sleepWithWorkerOrTimer(this._stepJitterMs, signal);
        }
      }
    }

    if (!signal.aborted && this._activeRunId === runId) {
      this._syncKernelStatus(KERNEL_STATUS.COMPLETED);
      this._bus?.emit(CORE_EVENTS.QUEUE_COMPLETED, { runId });
    }
  }

  async _runSingleAgentStep({ runId, workspace, task, stepNumber, userInput, lastAgentOutput, signal }) {
    const agent = workspace.agents.find((a) => a.id === task.agentId);
    if (!agent) {
      return { ok: false, error: `Агент "${task.agentId}" не найден в комнате.` };
    }

    const correlationId = `corr-${runId}-${Math.random().toString(36).slice(2, 7)}`;
    const span = this._trace.startSpan({
      runId,
      correlationId,
      agentId: agent.id,
      agentName: agent.name,
      initiatorId: task.ruleId,
      ruleId: task.ruleId,
      reason: task.reason,
      targetBus: task.targetBus
    });

    this._setAgentStatus(agent.id, AGENT_STATUS.PREPARING_CONTEXT);

    // Pre-Hook в изолированном Web Worker (ТЗ 5 PR-CHAT-06, D-13)
    let effectiveUserInput = userInput;
    if (agent.preHookCode && this._hooksRunner) {
      try {
        const preOut = await this._hooksRunner(agent.preHookCode, {
          phase: 'pre',
          userInput,
          lastAgentOutput,
          agentId: agent.id
        });
        if (typeof preOut === 'string') {
          effectiveUserInput = preOut;
        }
      } catch (err) {
        this._setAgentStatus(agent.id, AGENT_STATUS.ERROR);
        this._trace.finishSpan(span.spanId, { status: 'error', error: `Pre-Hook: ${err.message}` });
        return { ok: false, error: `Ошибка Pre-Hook узла ${agent.name}: ${err.message}` };
      }
    }

    const ctxPkg = buildContextPackage({
      agent,
      workspace,
      userInput: effectiveUserInput,
      lastAgentOutput
    });

    const studio = this._store.get('studio') || {};
    const providers = studio.providers || [];
    const primaryProvider = providers.find((p) => p.id === agent.providerId) || {
      id: 'mock-provider',
      protocol: 'mock'
    };

    const now = Date.now();
    const agentMsg = {
      id: `msg-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: agent.id,
      senderType: 'agent',
      senderName: agent.name,
      bus: task.targetBus || BUS_TYPE.PUBLIC,
      text: '',
      content: '',
      streaming: true,
      isStreaming: true,
      aborted: false,
      createdAt: now,
      timestamp: now
    };

    workspace.messages.push(agentMsg);
    await this._persistWorkspace(workspace);

    this._setAgentStatus(agent.id, AGENT_STATUS.STREAMING);

    const invokeProvider = async (prov, modelId, corrId, msgs) => {
      return this._networkClient.streamAgentCompletion({
        provider: prov,
        agent: { ...agent, modelId },
        systemPrompt: ctxPkg.systemPrompt,
        messages: msgs,
        signal,
        correlationId: corrId,
        onChunk: (delta) => {
          if (signal.aborted || this._activeRunId !== runId) return;
          agentMsg.text += delta;
          agentMsg.content = agentMsg.text;
          this._store.set('workspace', { ...workspace });
        }
      });
    };

    try {
      let result;
      try {
        result = await invokeProvider(primaryProvider, agent.modelId, correlationId, ctxPkg.messages);
      } catch (primaryErr) {
        if (primaryErr?.name === 'AbortError') throw primaryErr;
        // Индивидуальный Fallback провайдер/модель агента (ТЗ 6)
        if (agent.fallbackProviderId || agent.fallbackModelId) {
          const fbProvider =
            providers.find((p) => p.id === (agent.fallbackProviderId || agent.providerId)) || primaryProvider;
          const fbModel = agent.fallbackModelId || agent.modelId;
          agentMsg.text = '';
          agentMsg.content = '';
          result = await invokeProvider(fbProvider, fbModel, `${correlationId}-fallback`, ctxPkg.messages);
        } else {
          throw primaryErr;
        }
      }

      if (signal.aborted || this._activeRunId !== runId) {
        agentMsg.streaming = false;
        agentMsg.isStreaming = false;
        agentMsg.aborted = true;
        return { ok: false, error: 'Запрос прерван.' };
      }

      let finalText = result.text;

      // Проверка выходного контракта и 1 автозапрос на исправление (ТЗ 6)
      const check = validateAgentOutputContract(finalText, agent.outputContract);
      if (!check.valid && agent.outputContract?.autoRepair) {
        agentMsg.text = '';
        agentMsg.content = '';
        const repairMessages = [
          ...ctxPkg.messages,
          { role: 'assistant', text: finalText, content: finalText },
          {
            role: 'user',
            text: `Твой предыдущий ответ нарушил ожидаемый формат (${check.reason}). Исправь ответ строго по формату без лишних пояснений.`,
            content: `Твой предыдущий ответ нарушил ожидаемый формат (${check.reason}). Исправь ответ строго по формату без лишних пояснений.`
          }
        ];
        const repairRes = await invokeProvider(
          primaryProvider,
          agent.modelId,
          `${correlationId}-repair`,
          repairMessages
        );
        finalText = repairRes.text;
      }

      this._setAgentStatus(agent.id, AGENT_STATUS.POST_PROCESSING);

      // Post-Hook в изолированном Web Worker
      if (agent.postHookCode && this._hooksRunner) {
        finalText = await this._hooksRunner(agent.postHookCode, {
          phase: 'post',
          text: finalText,
          agentId: agent.id
        });
      }

      // Обработка служебного тега <memory_write> (ТЗ 8)
      finalText = this._extractAndApplyMemoryWrites(workspace, finalText);

      agentMsg.text = finalText;
      agentMsg.content = finalText;
      agentMsg.streaming = false;
      agentMsg.isStreaming = false;

      // Раздельный учёт реальных и оценочных счётчиков токенов и стоимости (ТЗ 8, D-10)
      const inTok = Number(result.usage?.inputTokens ?? result.usage?.promptTokens ?? 0);
      const outTok = Number(result.usage?.outputTokens ?? result.usage?.completionTokens ?? 0);
      const stepTokens = inTok + outTok;
      const stepCost = estimateSessionCostUsd({ inputTokens: inTok, outputTokens: outTok });
      const isEst = Boolean(result.isEstimatedUsage);

      const rt = this._store.get('runtime') || {};
      const prevUsage = rt.sessionUsage || {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedTokens: 0,
        actualTokens: 0,
        costUsd: 0
      };

      this._store.set('runtime', {
        ...rt,
        sessionUsage: {
          promptTokens: prevUsage.promptTokens + inTok,
          completionTokens: prevUsage.completionTokens + outTok,
          totalTokens: prevUsage.totalTokens + stepTokens,
          estimatedTokens: prevUsage.estimatedTokens + (isEst ? stepTokens : 0),
          actualTokens: prevUsage.actualTokens + (isEst ? 0 : stepTokens),
          costUsd: Number((prevUsage.costUsd + stepCost).toFixed(6))
        }
      });

      this._setAgentStatus(agent.id, AGENT_STATUS.DONE);
      this._trace.finishSpan(span.spanId, {
        status: 'done',
        inputTokens: inTok,
        outputTokens: outTok
      });

      await this._persistWorkspace(workspace);
      this._bus?.emit(CORE_EVENTS.QUEUE_STEP, { runId, stepNumber, agentId: agent.id });

      return { ok: true, message: agentMsg };
    } catch (err) {
      agentMsg.streaming = false;
      agentMsg.isStreaming = false;
      if (err?.name === 'AbortError' || signal.aborted) {
        agentMsg.aborted = true;
        this._setAgentStatus(agent.id, AGENT_STATUS.STANDBY);
        this._trace.finishSpan(span.spanId, { status: 'aborted' });
        await this._persistWorkspace(workspace);
        return { ok: false, error: 'Операция остановлена пользователем.' };
      }

      agentMsg.text = `[Ошибка узла ${agent.name}]: ${err.message}`;
      agentMsg.content = agentMsg.text;
      agentMsg.isError = true;
      this._setAgentStatus(agent.id, AGENT_STATUS.ERROR);
      this._trace.finishSpan(span.spanId, { status: 'error', error: err.message });
      await this._persistWorkspace(workspace);
      return { ok: false, error: err.message };
    }
  }

  _extractAndApplyMemoryWrites(workspace, text) {
    const regex = /<memory_write>([\s\S]*?)<\/memory_write>/gi;
    let cleaned = String(text ?? '');
    let match;

    while ((match = regex.exec(cleaned)) !== null) {
      const payload = match[1].trim();
      try {
        const parsed = JSON.parse(payload);
        if (parsed && typeof parsed === 'object') {
          workspace.memoryBank = { ...(workspace.memoryBank || {}), ...parsed };
        }
      } catch {
        const eqIdx = payload.indexOf('=');
        if (eqIdx > 0) {
          const k = payload.slice(0, eqIdx).trim();
          const v = payload.slice(eqIdx + 1).trim();
          workspace.memoryBank = { ...(workspace.memoryBank || {}), [k]: v };
        }
      }
    }

    return cleaned.replace(regex, '').trim();
  }

  _decrementTtlPins(workspace) {
    if (!Array.isArray(workspace.ttlPins)) return;
    workspace.ttlPins = workspace.ttlPins
      .map((pin) => ({ ...pin, remainingSteps: Number(pin.remainingSteps ?? 1) - 1 }))
      .filter((pin) => pin.remainingSteps > 0);
  }

  _setAgentStatus(agentId, status) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', {
      ...rt,
      agentStatuses: {
        ...(rt.agentStatuses || {}),
        [agentId]: status
      }
    });
  }

  _updateQueueTasks(queue) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', {
      ...rt,
      queueTasks: queue.map((q) => ({ agentId: q.agentId, ruleId: q.ruleId, reason: q.reason }))
    });
  }

  _haltQueue(runId, reason) {
    this._syncKernelStatus(KERNEL_STATUS.HALTED);
    this._bus?.emit(CORE_EVENTS.QUEUE_HALTED, { runId, reason });
    this._bus?.emit('orchestrator:halted', { runId, reason });
  }

  _waitWhilePaused(signal) {
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const onAbort = () => {
        this._pauseGate = null;
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this._pauseGate = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
    });
  }

  _releasePauseGate() {
    if (typeof this._pauseGate === 'function') {
      const fn = this._pauseGate;
      this._pauseGate = null;
      fn();
    }
  }

  _sleepWithWorkerOrTimer(ms, signal) {
    if (typeof this._delayFn === 'function') {
      return this._delayFn(ms, signal);
    }
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const id = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(id);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  async _persistWorkspace(workspace) {
    this._store.set('workspace', { ...workspace });
    if (this._workspaceRepo) {
      await this._workspaceRepo.save(workspace);
    }
  }
}

export const PrismOrchestrator = ConversationOrchestrator;
