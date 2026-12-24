/**
 * @fileoverview Главная точка входа PRISM v1.0 (ТЗ 3, 10, 12, 13, 14).
 * Инициализирует микроядро (EventBus, StateStore, CommandRegistry, ModuleRegistry),
 * слой хранения IndexedDB (4 домена + миграции), Web Crypto Vault, сетевой клиент,
 * оркестратор, фоновые Web Workers, плагины UI-панелей и оболочку Workbench.
 * @module app
 */

import { PrismNetworkClient } from './adapters/network-client.js';
import { CommandRegistry } from './core/command-registry.js';
import { TypedEventBus } from './core/event-bus.js';
import { ModuleRegistry } from './core/module-registry.js';
import { StateStore } from './core/state-store.js';
import { CORE_STATUS, TRANSPORT_STATUS } from './core/types.js';
import { createStudioSchema, createWorkspaceSchema } from './domain/schemas.js';
import { CheckpointManager } from './engine/checkpoint-manager.js';
import { ExecutionTraceRecorder } from './engine/execution-trace.js';
import { PrismOrchestrator } from './engine/orchestrator.js';
import { applyProjectTemplate } from './presets/project-templates.js';
import { WebCryptoVault } from './security/crypto-vault.js';
import { AssetPoolManager } from './storage/asset-pool.js';
import { PrismIdbAdapter } from './storage/idb-adapter.js';
import { runIdbMigrations } from './storage/migrations.js';
import { StudioRepository, WorkspaceRepository } from './storage/repositories.js';
import { TabSyncManager } from './storage/tab-sync.js';
import { ToastNotifier } from './ui/components/toast-notifier.js';
import { AssetBrowserPanel } from './ui/panels/asset-browser.js';
import { ContextXrayPanel } from './ui/panels/context-xray.js';
import { PatchbayCanvasPanel } from './ui/panels/patchbay-canvas.js';
import { PromptRackPanel } from './ui/panels/prompt-rack.js';
import { SelfCheckPanel } from './ui/panels/self-check.js';
import { VaultPanel } from './ui/panels/vault-panel.js';
import { WorkerIdePanel } from './ui/panels/worker-ide.js';
import { WorkbenchShell } from './ui/workbench-shell.js';

/**
 * Создаёт изолированный клиент для выполнения Pre/Post-хуков в Web Worker (ТЗ 5, 11).
 */
function createHooksWorkerRunner() {
  if (typeof Worker === 'undefined') {
    return async (_hookCode, payload) => payload;
  }

  let worker = null;
  try {
    worker = new Worker('./js/workers/hooks-sandbox.worker.js', { type: 'module' });
  } catch {
    return async (_hookCode, payload) => payload;
  }

  return (hookCode, payload, timeoutMs = 2000) =>
    new Promise((resolve, reject) => {
      const requestId = `hook-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const timer = setTimeout(() => {
        worker.removeEventListener('message', onMessage);
        reject(new Error('Превышено время выполнения пользовательского хука в Web Worker'));
      }, timeoutMs);

      const onMessage = (event) => {
        if (event.data?.requestId !== requestId) return;
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        if (event.data.ok) {
          resolve(event.data.result);
        } else {
          reject(new Error(event.data.error || 'Ошибка выполнения хука'));
        }
      };

      worker.addEventListener('message', onMessage);
      worker.postMessage({ requestId, hookCode, payload });
    });
}

/**
 * Создаёт планировщик задержек в фоновом Web Worker против троттлинга вкладок (ТЗ 14, 16).
 */
function createBackgroundDelayFn() {
  if (typeof Worker === 'undefined') {
    return (ms) => new Promise((r) => setTimeout(r, ms));
  }

  let worker = null;
  try {
    worker = new Worker('./js/workers/queue-scheduler.worker.js', { type: 'module' });
  } catch {
    return (ms) => new Promise((r) => setTimeout(r, ms));
  }

  return (delayMs, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const timerId = `tmr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const cleanup = () => {
        worker.removeEventListener('message', onMessage);
        signal?.removeEventListener('abort', onAbort);
      };
      const onMessage = (event) => {
        if (event.data?.type === 'fired' && event.data?.timerId === timerId) {
          cleanup();
          resolve();
        }
      };
      const onAbort = () => {
        worker.postMessage({ type: 'cancel', timerId });
        cleanup();
        resolve();
      };
      worker.addEventListener('message', onMessage);
      signal?.addEventListener('abort', onAbort, { once: true });
      worker.postMessage({ type: 'schedule', timerId, delayMs });
    });
}

async function bootstrapPrism() {
  const toast = new ToastNotifier();

  // 1. Запрос постоянного хранилища (ТЗ 10, 16)
  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {});
  }

  // 2. Инициализация IndexedDB (4 домена) и идемпотентных миграций со снимком отката
  const db = new PrismIdbAdapter();
  await db.open();
  await runIdbMigrations(db, 1);

  const studioRepo = new StudioRepository(db);
  const workspaceRepo = new WorkspaceRepository(db);
  const assetPool = new AssetPoolManager(db);
  const vault = new WebCryptoVault(db);
  await vault.init();

  // 3. Инициализация микроядра (EventBus, StateStore, CommandRegistry, ModuleRegistry)
  const bus = new TypedEventBus();
  const initialStudio = (await studioRepo.loadStudio()) || createStudioSchema();
  const savedWorkspaces = await workspaceRepo.list();
  const initialWorkspace = savedWorkspaces[0] || createWorkspaceSchema();

  const store = new StateStore({
    studio: initialStudio,
    workspace: initialWorkspace,
    runtime: {
      coreStatus: CORE_STATUS.IDLE,
      transportStatus: TRANSPORT_STATUS.DIRECT,
      breakpointsEnabled: false,
      stepCount: 0,
      agentStatuses: {},
      sessionUsage: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0
      },
      executionTrace: [],
      checkpoints: []
    }
  });

  // Если это первый запуск (нет сохранённых комнат), применяем пресет «Демо-песочница без ключа»
  if (savedWorkspaces.length === 0) {
    applyProjectTemplate(store, 'demo-sandbox');
  }

  const commands = new CommandRegistry(bus);
  const registry = new ModuleRegistry({ bus, store, commands });

  // 4. Межвкладочная синхронизация метаданных через BroadcastChannel (без передачи секретов)
  const tabSync = new TabSyncManager({
    onRemoteChange: async (msg) => {
      if (msg.domain === 'studio') {
        const freshStudio = await studioRepo.loadStudio();
        if (freshStudio) store.set('studio', freshStudio, { silent: false });
      } else if (msg.domain === 'workspace' && msg.entityId === store.get('workspace.id')) {
        const freshWs = await workspaceRepo.getById(msg.entityId);
        if (freshWs) store.set('workspace', freshWs, { silent: false });
      }
    }
  });

  // Автосохранение изменений в IndexedDB
  let saveTimer = null;
  const schedulePersist = (domain) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (domain === 'studio') {
        await studioRepo.saveStudio(store.get('studio'));
        tabSync.notifyChange('studio', 'default');
      } else if (domain === 'workspace') {
        const ws = store.get('workspace');
        if (!ws.ephemeral) {
          await workspaceRepo.save(ws);
          tabSync.notifyChange('workspace', ws.id);
        }
      }
    }, 250);
  };

  store.watch('studio', () => schedulePersist('studio'));
  store.watch('workspace', () => schedulePersist('workspace'));

  // 5. Сетевой клиент, трассировка, контрольные точки и оркестратор
  const networkClient = new PrismNetworkClient({
    vault,
    bus,
    getEgressAllowlist: () => store.get('studio.egressAllowlist') || []
  });

  const traceRecorder = new ExecutionTraceRecorder(store);
  const checkpointManager = new CheckpointManager({ store, bus });
  const runHookInWorker = createHooksWorkerRunner();
  const delayInWorker = createBackgroundDelayFn();

  const orchestrator = new PrismOrchestrator({
    store,
    bus,
    networkClient,
    checkpointManager,
    traceRecorder,
    runHookInWorker,
    delayFn: delayInWorker
  });

  // Предупреждение при срабатывании детектора зацикливания или лимитов
  bus.on('engine:halted', ({ reason }) => {
    toast.show(`Очередь остановлена: ${reason}`, { type: 'warn', durationMs: 6000 });
  });

  // 6. Регистрация декларативных UI-панелей через ModuleRegistry (ADR-03)
  registry.registerModule(PatchbayCanvasPanel);
  registry.registerModule(PromptRackPanel);
  registry.registerModule(ContextXrayPanel);
  registry.registerModule(WorkerIdePanel);
  registry.registerModule(VaultPanel);
  registry.registerModule(AssetBrowserPanel);
  registry.registerModule(SelfCheckPanel);

  // 7. Монтирование главной оболочки Workbench DAW/IDE
  const shell = new WorkbenchShell({
    store,
    bus,
    commands,
    registry,
    orchestrator,
    checkpointManager,
    assetPool,
    vault,
    networkClient
  });

  // 8. Регистрация системных команд (для Command Palette и горячих клавиш)
  commands.register({
    id: 'app.toggleMode',
    title: 'Переключить режим Simple / Pro Mode',
    category: 'Вид',
    shortcut: 'F10',
    execute: () => {
      const next = store.get('studio.mode') === 'simple' ? 'pro' : 'simple';
      store.set('studio.mode', next);
    }
  });

  commands.register({
    id: 'ui.openCommandPalette',
    title: 'Открыть командную палитру',
    category: 'Навигация',
    shortcut: 'Ctrl+K',
    execute: () => shell.openCommandPalette()
  });

  commands.register({
    id: 'ui.openTemplatesModal',
    title: 'Выбрать шаблон старта (Demo / Цепочка / Пустой холст)',
    category: 'Проект',
    execute: () => shell.openTemplatesModal()
  });

  commands.register({
    id: 'ui.openStudioSettings',
    title: 'Настройки Студии (Тема и Плотность)',
    category: 'Настройки',
    execute: () => shell.openStudioSettingsModal()
  });

  commands.register({
    id: 'engine.createCheckpoint',
    title: 'Создать контрольную точку (Checkpoint)',
    category: 'Время',
    execute: () => {
      checkpointManager.createCheckpoint('Ручная точка');
      toast.show('Контрольная точка сохранена.');
    }
  });

  commands.register({
    id: 'engine.stop',
    title: 'Остановить активную очередь',
    category: 'Транспорт',
    execute: () => orchestrator.stop('Остановлено из Command Palette')
  });

  shell.mount();

  // Экспортируем отладочный интерфейс только для диагностики и автотестов
  window.__PRISM__ = {
    version: '1.0.0',
    bus,
    store,
    commands,
    registry,
    orchestrator,
    checkpointManager,
    vault,
    assetPool,
    networkClient
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapPrism, { once: true });
  } else {
    bootstrapPrism();
  }
}
