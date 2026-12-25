/**
 * @fileoverview Мультиагентный оркестратор очереди выполнения (ТЗ 4, 5, 6, 8).
 * @module engine/orchestrator
 */

import { AGENT_STATUS, BUS_TYPE, CORE_STATUS, USER_ID } from '../core/types.js';
import { validateAgentOutputContract } from '../domain/schemas.js';
import { resolveNextTargets } from '../domain/routing-matrix.js';
import { buildContextPackage } from '../domain/context-builder.js';
import { checkLoopAndBudgetGuardrails, estimateSessionCostUsd } from '../domain/guardrails.js';
import { createCheckpointRecord, rewindWorkspace, branchWorkspace } from './checkpoint-manager.js';
import { ExecutionTraceRecorder } from './execution-trace.js';

export class ConversationOrchestrator {
  constructor({ store, bus, networkClient, workspaceRepo, hooksRunner = null, delayFn = null, stepJitterMs = 0 }) {
    this._store = store;
    this._bus = bus;
    this._network = networkClient;
    this._workspaceRepo = workspaceRepo;
    this._hooksRunner = hooksRunner;
    this._delayFn = delayFn;
    this._stepJitterMs = Number(stepJitterMs) || 0;
    this._trace = new ExecutionTraceRecorder();

    this._activeRunId = null;
    this._abortController = null;
    this._paused = false;
    this._stepAllowance = 0;
    this._pauseWaiters = [];
    this._stepCompletedWaiters = [];
  }

  getTrace() {
    return this._trace.getAll();
  }

  setBreakpoints(enabled) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', { ...rt, breakpointsEnabled: Boolean(enabled) });
  }

  setStepJitterMs(ms) {
    this._stepJitterMs = Math.max(0, Number(ms) || 0);
  }

  play() {
    const rt = this._store.get('runtime') || {};
    // Если очередь стоит на паузе Breakpoint, кнопка Play снимает пошаговую остановку и продолжает до конца (D-28)
    const nextBreakpoints = rt.pauseReason === 'Breakpoint' ? false : Boolean(rt.breakpointsEnabled);
    this._paused = false;
    this._stepAllowance = 0;
    if (this._activeRunId) {
      this._setKernelStatus(CORE_STATUS.RUNNING, null);
      if (nextBreakpoints !== Boolean(rt.breakpointsEnabled)) {
        const curRt = this._store.get('runtime') || {};
        this._store.set('runtime', { ...curRt, breakpointsEnabled: nextBreakpoints });
      }
    }
    this._flushPauseWaiters();
  }

  pause(reason = 'User') {
    if (!this._activeRunId) return;
    this._paused = true;
    this._setKernelStatus(CORE_STATUS.PAUSED, reason);
  }

  step() {
    if (!this._activeRunId) return;
    this._paused = false;
    this._stepAllowance = 1;
    this._setKernelStatus(CORE_STATUS.STEPPING, null);
    this._flushPauseWaiters();
  }

  stop() {
    const runId = this._activeRunId;
    this._activeRunId = null;
    this._paused = false;
    this._stepAllowance = 0;
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    this._flushPauseWaiters();
    const ws = this._store.get('workspace');
    if (ws && Array.isArray(ws.messages)) {
      const cleaned = ws.messages.map((m) =>
        m.streaming || m.isStreaming ? { ...m, streaming: false, isStreaming: false, aborted: true } : m
      );
      this._store.set('workspace', { ...ws, messages: cleaned });
    }
    this._setKernelStatus(CORE_STATUS.IDLE, null);
    if (runId) {
      this._bus?.emit('orchestrator:stopped', { runId });
    }
  }

  async rewindToMessage(messageId) {
    const ws = this._store.get('workspace');
    if (!ws) return;
    const nextWs = rewindWorkspace(ws, messageId);
    this._store.set('workspace', nextWs);
    await this._workspaceRepo?.save(nextWs);
  }

  async branchFromMessage(messageId, newName) {
    const ws = this._store.get('workspace');
    if (!ws) return null;
    const branched = branchWorkspace(ws, messageId, newName);
    this._store.set('workspace', branched);
    await this._workspaceRepo?.save(branched);
    return branched;
  }

  async submitUserMessage(payload) {
    const text = String(payload?.text ?? payload?.content ?? '').trim();
    const attachments = Array.isArray(payload?.attachments) ? payload.attachments : [];
    const dryRun = Boolean(payload?.dryRun);
    const manualTriggerRuleId = payload?.manualTriggerRuleId || null;

    const ws = this._store.get('workspace');
    if (!ws) throw new Error('Рабочая комната не выбрана.');

    const userMsg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: USER_ID,
      senderType: 'user',
      senderName: 'Вы',
      bus: BUS_TYPE.PUBLIC,
      text,
      content: text,
      attachments,
      createdAt: Date.now(),
      timestamp: Date.now()
    };

    if (dryRun) {
      const targets = resolveNextTargets({
        message: userMsg,
        agents: ws.agents || [],
        rules: ws.routingRules || [],
        stepNumber: 1,
        manualTriggerRuleId
      });
      const studio = this._store.get('studio') || {};
      const plan = targets.map((t) => {
        const ag = (ws.agents || []).find((a) => a.id === t.agentId);
        const pkg = ag
          ? buildContextPackage({ agent: ag, workspace: { ...ws, messages: [...(ws.messages || []), userMsg] }, userInput: text, studioMode: studio.mode || 'pro' })
          : { xray: { usedTokens: 0 } };
        return {
          agentId: t.agentId,
          agentName: ag?.name || t.agentId,
          ruleId: t.ruleId,
          reason: t.reason,
          targetBus: t.targetBus,
          estimatedTokens: pkg.xray.usedTokens
        };
      });
      this._bus?.emit('orchestrator:dryrun', { plan });
      return { dryRun: true, plan };
    }

    // Завершаем предыдущий запуск при новой отправке и сбрасываем счётчик шагов (D-09)
    if (this._activeRunId) {
      this.stop();
    }

    const autoCheckpoint = createCheckpointRecord(ws, 'Автоснимок перед запуском');
    const nextWs = {
      ...ws,
      checkpoints: [...(ws.checkpoints || []).slice(-19), autoCheckpoint],
      messages: [...(ws.messages || []), userMsg]
    };
    this._store.set('workspace', nextWs);
    await this._workspaceRepo?.save(nextWs);

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this._activeRunId = runId;
    this._abortController = new AbortController();

    const rt = this._store.get('runtime') || {};
    const startPaused = Boolean(rt.breakpointsEnabled);
    this._paused = startPaused;
    this._stepAllowance = 0;

    this._store.set('runtime', {
      ...rt,
      activeRunId: runId,
      stepCount: 0,
      kernelStatus: startPaused ? CORE_STATUS.PAUSED : CORE_STATUS.RUNNING,
      coreStatus: startPaused ? CORE_STATUS.PAUSED : CORE_STATUS.RUNNING,
      pauseReason: startPaused ? 'Breakpoint' : null,
      sessionUsage: rt.sessionUsage || {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedTokens: 0,
        actualTokens: 0,
        costUsd: 0
      }
    });

    if (startPaused) {
      this._bus?.emit('orchestrator:paused', { runId, reason: 'Breakpoint' });
    }

    await this._runQueueLoop(runId, userMsg, manualTriggerRuleId);
    return { runId };
  }

  async _runQueueLoop(runId, initialMessage, manualTriggerRuleId) {
    const signal = this._abortController?.signal;
    let pendingBatch = [initialMessage];
    let firstPass = true;
    let lastAgentOutput = '';
    const completedInTurn = [];

    try {
      while (this._activeRunId === runId && pendingBatch.length > 0) {
        if (signal?.aborted) break;

        const ws = this._store.get('workspace');
        const rt = this._store.get('runtime') || {};
        const limits = ws?.limits || {};
        const maxAutoSteps = Number(limits.maxAutoSteps ?? 8);

        const nextTriggers = [];
        const seenInWave = new Set();

        for (const triggerMsg of pendingBatch) {
          const resolved = resolveNextTargets({
            message: triggerMsg,
            agents: ws.agents || [],
            rules: ws.routingRules || [],
            stepNumber: (rt.stepCount || 0) + 1,
            completedAgentIdsInTurn: completedInTurn,
            manualTriggerRuleId: firstPass ? manualTriggerRuleId : null
          });
          for (const item of resolved) {
            if (!seenInWave.has(item.agentId)) {
              seenInWave.add(item.agentId);
              nextTriggers.push({ ...item, triggerMessage: triggerMsg });
            }
          }
        }
        firstPass = false;

        if (nextTriggers.length === 0) {
          break;
        }

        const waveResponses = [];

        // Параллельный веер (Fan-out) для всех целей текущей волны (ТЗ 5 PR-CHAT-02)
        const executeSingleTask = async (task) => {
          if (this._activeRunId !== runId || signal?.aborted) return null;

          // Проверка точек останова и пользовательской паузы перед каждым шагом (D-28)
          const curRtBefore = this._store.get('runtime') || {};
          if (this._paused) {
            await this._waitWhilePaused(runId);
            if (this._activeRunId !== runId || signal?.aborted) return null;
          } else if (curRtBefore.breakpointsEnabled && this._stepAllowance <= 0) {
            this._paused = true;
            this._setKernelStatus(CORE_STATUS.PAUSED, 'Breakpoint');
            this._bus?.emit('orchestrator:paused', { runId, reason: 'Breakpoint' });
            await this._waitWhilePaused(runId);
            if (this._activeRunId !== runId || signal?.aborted) return null;
          }

          if (this._stepAllowance > 0) {
            this._stepAllowance -= 1;
          }

          const latestWs = this._store.get('workspace');
          const latestRt = this._store.get('runtime') || {};
          const currentStep = (latestRt.stepCount || 0) + 1;

          // Проверка лимитов шагов, токенов, бюджета и зацикливания
          const recentAgentTexts = (latestWs.messages || [])
            .filter((m) => m.senderId !== USER_ID)
            .map((m) => m.text ?? m.content ?? '');

          const guard = checkLoopAndBudgetGuardrails({
            stepCount: currentStep,
            maxAutoSteps,
            sessionTokens: Number(latestRt.sessionUsage?.totalTokens || 0),
            maxSessionTokens: Number(limits.maxSessionTokens ?? 0),
            sessionCostUsd: Number(latestRt.sessionUsage?.costUsd || 0),
            maxSessionCostUsd: Number(limits.maxSessionCostUsd ?? 0),
            recentAgentTexts
            stagnationWindow: 3
          });

          if (guard.halted) {
            this._activeRunId = null;
            this._setKernelStatus(CORE_STATUS.HALTED, guard.reason);
            this._bus?.emit('orchestrator:halted', { runId, reason: guard.reason });
            this._bus?.emit('engine:halted', { runId, reason: guard.reason });
            return null;
          }

          if (guard.stagnated) {
            this._paused = true;
            this._setKernelStatus(CORE_STATUS.PAUSED, guard.reason);
            this._bus?.emit('orchestrator:paused', { runId, reason: guard.reason });
            await this._waitWhilePaused(runId);
            if (this._activeRunId !== runId || signal?.aborted) return null;
          }

          // Настраиваемая пауза между шагами в фоновом Web Worker (D-14)
          if (this._stepJitterMs > 0) {
            if (typeof this._delayFn === 'function') {
              await this._delayFn(this._stepJitterMs, signal);
            } else {
              await new Promise((r) => setTimeout(r, this._stepJitterMs));
            }
            if (this._activeRunId !== runId || signal?.aborted) return null;
          }

          this._store.set('runtime', {
            ...(this._store.get('runtime') || {}),
            stepCount: currentStep
          });

          const agent = (latestWs.agents || []).find((a) => a.id === task.agentId);
          if (!agent) return null;

          const studio = this._store.get('studio') || {};
          const providers = studio.providers || [];
          const primaryProvider = providers.find((p) => p.id === agent.providerId) || { id: 'mock', protocol: 'mock' };
          const fallbackProvider = agent.fallbackProviderId
            ? providers.find((p) => p.id === agent.fallbackProviderId) || null
            : null;

          // Выполнение Pre-Hook в изолированном Web Worker с подменой входного текста (D-13)
          let effectiveUserText = String(task.triggerMessage?.text ?? task.triggerMessage?.content ?? '');
          if (agent.preHookCode && typeof this._hooksRunner === 'function') {
            try {
              const hookOut = await this._hooksRunner(agent.preHookCode, {
                phase: 'pre',
                text: effectiveUserText,
                agentId: agent.id
              });
              if (hookOut && typeof hookOut.text === 'string') {
                effectiveUserText = hookOut.text;
              }
            } catch (hookErr) {
              const reason = `Ошибка Pre-Hook узла ${agent.name}: ${hookErr.message}`;
              this._activeRunId = null;
              this._setKernelStatus(CORE_STATUS.HALTED, reason);
              this._bus?.emit('orchestrator:halted', { runId, reason });
              return null;
            }
          }

          const workspaceForContext = {
            ...latestWs,
            messages: (latestWs.messages || []).map((m) =>
              m.id === task.triggerMessage?.id
                ? { ...m, text: effectiveUserText, content: effectiveUserText }
                : m
            )
          };

          const pkg = buildContextPackage({
            agent,
            workspace: workspaceForContext,
            userInput: effectiveUserText,
            lastAgentOutput,
            studioMode: studio.mode || 'pro'
          });

          const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          const correlationId = `corr-${runId}-${agent.id}-${currentStep}`;
          const startedAt = Date.now();

          const draftMsg = {
            id: msgId,
            senderId: agent.id,
            senderType: 'agent',
            senderName: agent.name,
            bus: task.targetBus || BUS_TYPE.PUBLIC,
            text: '',
            content: '',
            streaming: true,
            isStreaming: true,
            createdAt: startedAt,
            timestamp: startedAt
          };

          const wsWithDraft = this._store.get('workspace');
          this._store.set('workspace', {
            ...wsWithDraft,
            messages: [...(wsWithDraft.messages || []), draftMsg]
          });

          const updateMsgContent = (nextText, isDone = false, isError = false) => {
            const curWs = this._store.get('workspace');
            if (!curWs) return;
            const updatedMsgs = (curWs.messages || []).map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    text: nextText,
                    content: nextText,
                    streaming: !isDone,
                    isStreaming: !isDone,
                    isError
                  }
                : m
            );
            this._store.set('workspace', { ...curWs, messages: updatedMsgs });
          };

          let streamedBuffer = '';
          let completionResult = null;

          try {
            completionResult = await this._network.streamAgentCompletion({
              provider: primaryProvider,
              agent,
              systemPrompt: pkg.systemPrompt,
              messages: pkg.messages,
              signal,
              correlationId,
              onChunk: (delta) => {
                if (this._activeRunId !== runId || signal?.aborted) return;
                streamedBuffer += delta;
                updateMsgContent(streamedBuffer, false, false);
              }
            });
          } catch (primaryErr) {
            if (primaryErr?.name === 'AbortError' || this._activeRunId !== runId) return null;
            if (fallbackProvider) {
              streamedBuffer = '';
              const fbAgent = { ...agent, modelId: agent.fallbackModelId || agent.modelId };
              completionResult = await this._network.streamAgentCompletion({
                provider: fallbackProvider,
                agent: fbAgent,
                systemPrompt: pkg.systemPrompt,
                messages: pkg.messages,
                signal,
                correlationId: `${correlationId}-fallback`,
                onChunk: (delta) => {
                  if (this._activeRunId !== runId || signal?.aborted) return;
                  streamedBuffer += delta;
                  updateMsgContent(streamedBuffer, false, false);
                }
              });
            } else {
              throw primaryErr;
            }
          }

          if (this._activeRunId !== runId || signal?.aborted) return null;

          let finalText = completionResult?.text ?? streamedBuffer;

          // Валидация выходного контракта + 1 автоматический запрос на самоисправление (ТЗ 6)
          const contractCheck = validateAgentOutputContract(finalText, agent.outputContract);
          if (!contractCheck.valid && agent.outputContract?.autoRepair) {
            const repairPrompt = [
              ...pkg.messages,
              { role: 'assistant', content: finalText, text: finalText },
              {
                role: 'user',
                content: `Предыдущий ответ нарушил формат (${contractCheck.error}). Исправь ответ строго в требуемом формате.`,
                text: `Предыдущий ответ нарушил формат (${contractCheck.error}). Исправь ответ строго в требуемом формате.`
              }
            ];
            let repairedBuffer = '';
            const repairRes = await this._network.streamAgentCompletion({
              provider: primaryProvider,
              agent,
              systemPrompt: pkg.systemPrompt,
              messages: repairPrompt,
              signal,
              correlationId: `${correlationId}-repair`,
              onChunk: (delta) => {
                repairedBuffer += delta;
                updateMsgContent(repairedBuffer, false, false);
              }
            });
            finalText = repairRes?.text ?? repairedBuffer;
          }

          // Выполнение Post-Hook в изолированном Web Worker
          if (agent.postHookCode && typeof this._hooksRunner === 'function') {
            const postOut = await this._hooksRunner(agent.postHookCode, {
              phase: 'post',
              text: finalText,
              agentId: agent.id
            });
            if (postOut && typeof postOut.text === 'string') {
              finalText = postOut.text;
            }
          }

          // Извлечение и применение тега <memory_write> (ТЗ 8)
          const memMatch = finalText.match(/<memory_write>([\s\S]*?)<\/memory_write>/i);
          if (memMatch) {
            finalText = finalText.replace(memMatch[0], '').trim();
            const rawMem = memMatch[1].trim();
            const curWsMem = this._store.get('workspace');
            const nextMemory = { ...(curWsMem.memoryBank || {}) };
            try {
              const parsedObj = JSON.parse(rawMem);
              if (parsedObj && typeof parsedObj === 'object') {
                Object.assign(nextMemory, parsedObj);
              }
            } catch {
              const eqIdx = rawMem.indexOf('=');
              if (eqIdx > 0) {
                nextMemory[rawMem.slice(0, eqIdx).trim()] = rawMem.slice(eqIdx + 1).trim();
              }
            }
            this._store.set('workspace', { ...curWsMem, memoryBank: nextMemory });
          }

          updateMsgContent(finalText, true, false);

          // Уменьшение TTL-закреплений на 1 шаг
          const wsAfterStep = this._store.get('workspace');
          if (Array.isArray(wsAfterStep?.ttlPins) && wsAfterStep.ttlPins.length > 0) {
            const nextPins = wsAfterStep.ttlPins
              .map((p) => ({ ...p, remainingSteps: Number(p.remainingSteps ?? 1) - 1 }))
              .filter((p) => p.remainingSteps > 0);
            this._store.set('workspace', { ...wsAfterStep, ttlPins: nextPins });
          }

          // Обновление счётчиков токенов и стоимости с учётом тарифов провайдера (D-10)
          const u = completionResult?.usage || {};
          const pTok = Number(u.promptTokens ?? u.inputTokens ?? 0);
          const cTok = Number(u.completionTokens ?? u.outputTokens ?? 0);
          const stepTokens = pTok + cTok;
          const isEst = Boolean(completionResult?.isEstimatedUsage);
          const stepCost = estimateSessionCostUsd(pTok, cTok, primaryProvider.pricing);

          const rtNow = this._store.get('runtime') || {};
          const prevUsage = rtNow.sessionUsage || {};
          const nextUsage = {
            promptTokens: (prevUsage.promptTokens || 0) + pTok,
            completionTokens: (prevUsage.completionTokens || 0) + cTok,
            totalTokens: (prevUsage.totalTokens || 0) + stepTokens,
            estimatedTokens: (prevUsage.estimatedTokens || 0) + (isEst ? stepTokens : 0),
            actualTokens: (prevUsage.actualTokens || 0) + (isEst ? 0 : stepTokens),
            costUsd: Number(((prevUsage.costUsd || 0) + stepCost).toFixed(6))
          };
          this._store.set('runtime', { ...rtNow, sessionUsage: nextUsage });

          this._trace.recordSpan({
            runId,
            correlationId,
            agentId: agent.id,
            agentName: agent.name,
            initiatorId: task.triggerMessage?.senderId || USER_ID,
            ruleId: task.ruleId,
            reason: task.reason,
            targetBus: task.targetBus || BUS_TYPE.PUBLIC,
            startedAt,
            endedAt: Date.now(),
            status: 'done',
            inputTokens: pTok,
            outputTokens: cTok
          });

          completedInTurn.push(agent.id);
          lastAgentOutput = finalText;

          // Если очередь в режиме Breakpoints и разрешённый шаг исчерпан, ставим паузу после этого шага (D-28)
          const postStepRt = this._store.get('runtime') || {};
          if (postStepRt.breakpointsEnabled && this._stepAllowance <= 0 && this._activeRunId === runId) {
            this._paused = true;
            this._setKernelStatus(CORE_STATUS.PAUSED, 'Breakpoint');
            this._bus?.emit('orchestrator:paused', { runId, reason: 'Breakpoint' });
          }

          return {
            id: msgId,
            senderId: agent.id,
            senderType: 'agent',
            senderName: agent.name,
            bus: task.targetBus || BUS_TYPE.PUBLIC,
            text: finalText,
            content: finalText
          };
        };

        const results = await Promise.allSettled(nextTriggers.map((t) => executeSingleTask(t)));
        const errorPolicy = ws?.errorPolicy || 'halt';
        let waveFailed = false;

        for (let i = 0; i < results.length; i += 1) {
          const res = results[i];
          const task = nextTriggers[i];
          if (res.status === 'fulfilled' && res.value) {
            waveResponses.push(res.value);
          } else if (res.status === 'rejected') {
            const ag = (ws.agents || []).find((a) => a.id === task.agentId);
            const errText = `[Ошибка узла ${ag?.name || task.agentId}]: ${res.reason?.message || 'Сбой запроса'}`;
            const curWs = this._store.get('workspace');
            const msgs = (curWs.messages || []).map((m) =>
              m.senderId === task.agentId && (m.streaming || m.isStreaming)
                ? { ...m, text: errText, content: errText, streaming: false, isStreaming: false, isError: true }
                : m
            );
            this._store.set('workspace', { ...curWs, messages: msgs });
            if (errorPolicy !== 'continue') {
              waveFailed = true;
              this._activeRunId = null;
              this._setKernelStatus(CORE_STATUS.HALTED, res.reason?.message || 'Ошибка узла');
              this._bus?.emit('orchestrator:halted', { runId, reason: res.reason?.message || 'Ошибка узла' });
              break;
            }
          }
        }

        if (waveFailed || this._activeRunId !== runId) {
          break;
        }

        pendingBatch = waveResponses;
      }

      if (this._activeRunId === runId) {
        this._activeRunId = null;
        this._setKernelStatus(CORE_STATUS.COMPLETED, null);
        this._bus?.emit('orchestrator:completed', { runId });
      }
    } finally {
      const finalWs = this._store.get('workspace');
      if (finalWs) {
        await this._workspaceRepo?.save(finalWs);
      }
    }
  }

  _setKernelStatus(status, pauseReason = null) {
    const rt = this._store.get('runtime') || {};
    this._store.set('runtime', {
      ...rt,
      activeRunId: this._activeRunId,
      kernelStatus: status,
      coreStatus: status,
      pauseReason
    });
  }

  _waitWhilePaused(runId) {
    return new Promise((resolve) => {
      if (!this._paused || this._activeRunId !== runId) {
        resolve();
        return;
      }
      this._pauseWaiters.push(resolve);
    });
  }

  _flushPauseWaiters() {
    while (this._pauseWaiters.length > 0) {
      const fn = this._pauseWaiters.shift();
      fn();
    }
  }
}

export const PrismOrchestrator = ConversationOrchestrator;
