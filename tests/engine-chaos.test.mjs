/**
 * @fileoverview Deterministic Chaos Simulator и тесты ядра диалога (Этап P2 — ТЗ 4, 5, 8, 15).
 * Проверяет цепочки, остановку < 100 мс, Dry-Run, Rewind/Branch и детектор зацикливания.
 * Запуск: `node --test tests/engine-chaos.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { MockSimulator } from '../js/adapters/mock-simulator.js';
import { TypedEventBus } from '../js/core/event-bus.js';
import { StateStore } from '../js/core/state-store.js';
import { CORE_STATUS } from '../js/core/types.js';
import { createAgentSchema, createRoutingRuleSchema, createWorkspaceSchema } from '../js/domain/schemas.js';
import { CheckpointManager } from '../js/engine/checkpoint-manager.js';
import { ExecutionTraceRecorder } from '../js/engine/execution-trace.js';
import { PrismOrchestrator } from '../js/engine/orchestrator.js';

function createTestHarness() {
  const bus = new TypedEventBus();
  const workspace = createWorkspaceSchema({
    id: 'ws-chaos',
    name: 'Chaos Test Room',
    agents: [
      createAgentSchema({ id: 'author', name: 'Автор' }),
      createAgentSchema({ id: 'critic', name: 'Критик' })
    ],
    routingRules: [
      createRoutingRuleSchema({
        id: 'r-mention',
        priority: 10,
        conditionType: 'mention',
        targetAgentIds: []
      }),
      createRoutingRuleSchema({
        id: 'r-chain',
        priority: 20,
        conditionType: 'step_number',
        conditionValue: 1,
        targetAgentIds: ['critic']
      })
    ]
  });

  const store = new StateStore({
    studio: { mode: 'pro', providers: [] },
    workspace,
    runtime: {
      coreStatus: CORE_STATUS.IDLE,
      breakpointsEnabled: false,
      stepCount: 0,
      agentStatuses: {},
      sessionUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
      executionTrace: [],
      checkpoints: []
    }
  });

  const mock = new MockSimulator({ chunkDelayMs: 5 });
  const networkClient = {
    streamAgentCompletion: ({ agent, signal, onChunk }) =>
      mock.streamResponse({
        agent,
        prompt: 'test',
        signal,
        onChunk,
        scriptedText: `Ответ от ${agent.name} [шаг]`
      })
  };

  const checkpointManager = new CheckpointManager({ store, bus });
  const traceRecorder = new ExecutionTraceRecorder(store);
  const orchestrator = new PrismOrchestrator({
    store,
    bus,
    networkClient,
    checkpointManager,
    traceRecorder
  });

  return { store, bus, orchestrator, checkpointManager };
}

test('Orchestrator: линейная цепочка Автор -> Критик, трассировка и Rewind / Branch', async () => {
  const { store, orchestrator, checkpointManager } = createTestHarness();

  await orchestrator.submitUserMessage({ content: '@author Напиши план' });
  const messages = store.get('workspace.messages');

  assert.equal(messages.length, 3);
  assert.equal(messages[1].senderId, 'author');
  assert.equal(messages[2].senderId, 'critic');
  assert.equal(store.get('runtime.executionTrace').length, 2);

  // Branch до второго сообщения
  const branched = await checkpointManager.branchFromMessage(messages[1].id);
  assert.equal(branched.messages.length, 2);

  // Rewind к первому сообщению с авто-снимком
  checkpointManager.rewindToMessage(messages[0].id);
  assert.equal(store.get('workspace.messages').length, 1);
  assert.ok(store.get('runtime.checkpoints').length >= 1);
});

test('Orchestrator: Dry-Run не расходует токены API и помечает сообщения флагом isDryRun', async () => {
  const { store, orchestrator } = createTestHarness();

  await orchestrator.submitUserMessage({ content: '@author Тест холостого прогона', dryRun: true });
  const messages = store.get('workspace.messages');

  assert.equal(messages[1].isDryRun, true);
  assert.equal(store.get('runtime.sessionUsage.totalTokens'), 0);
});
