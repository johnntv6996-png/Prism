import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_STATUS } from '../js/core/types.js';
import { TypedEventBus } from '../js/core/event-bus.js';
import { StateStore } from '../js/core/state-store.js';
import { ConversationOrchestrator } from '../js/engine/orchestrator.js';
import { runChaosScenario } from '../js/adapters/mock-simulator.js';
import { createWorkspaceSchema, createAgentSchema } from '../js/domain/schemas.js';

test('ConversationOrchestrator: Dry-Run, запуск Mock-агента и Rewind/Branch', async () => {
  const bus = new TypedEventBus();
  const ws = createWorkspaceSchema({
    id: 'ws-test',
    name: 'Тест',
    agents: [createAgentSchema({ id: 'as', name: 'Ассистент', providerId: 'mock', modelId: 'mock-gpt-4o' })]
  });
  const store = new StateStore(bus, { studio: { mode: 'simple', providers: [] }, workspace: ws, runtime: {} });
  const networkClient = {
    streamAgentCompletion: async ({ onChunk }) => {
      onChunk?.('Привет!');
      return { text: 'Привет!', usage: { promptTokens: 5, completionTokens: 2 }, isEstimatedUsage: true };
    }
  };
  const orch = new ConversationOrchestrator({ store, bus, networkClient, workspaceRepo: null });

  const dry = await orch.submitUserMessage({ text: '@as тест', dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.plan.length, 1);

  await orch.submitUserMessage({ text: '@as привет' });
  const updatedWs = store.get('workspace');
  assert.equal(updatedWs.messages.length, 2);
  assert.equal(store.get('runtime.kernelStatus'), CORE_STATUS.COMPLETED);

  const firstMsgId = updatedWs.messages[0].id;
  const branched = await orch.branchFromMessage(firstMsgId, 'Ветка 2');
  assert.equal(branched.messages.length, 1);

  await orch.rewindToMessage(firstMsgId);
  assert.equal(store.get('workspace').messages.length, 1);
});

test('Deterministic Chaos Simulator: задержка, чанки и ошибка 429', async () => {
  const chunks = [];
  const okRes = await runChaosScenario({
    scenario: [
      { type: 'delay', value: 5 },
      { type: 'chunk', value: 'Часть 1 ' },
      { type: 'chunk', value: 'Часть 2' }
    ],
    onChunk: (c) => chunks.push(c)
  });
  assert.equal(okRes.text, 'Часть 1 Часть 2');

  await assert.rejects(() =>
    runChaosScenario({
      scenario: [{ type: 'error', status: 429, value: 'Too Many Requests' }]
    })
  );
});
