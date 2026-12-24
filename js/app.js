/**
 * @fileoverview Главная точка инициализации PRISM v1.0 (Production Baseline — ТЗ 3.0).
 * Связывает микроядро, хранилище IndexedDB, Web Crypto Vault, Web Workers, оркестратор и UI.
 * @module app
 */

import { CORE_API_VERSION, CORE_EVENTS, KERNEL_STATUS } from './core/types.js';
import { TypedEventBus } from './core/event-bus.js';
import { StateStore } from './core/state-store.js';
import { CommandRegistry } from './core/command-registry.js';
import { ModuleRegistry } from './core/module-registry.js';

import { IdbAdapter } from './storage/idb-adapter.js';
import { runSafeMigration } from './storage/migrations.js';
import { StudioRepository, WorkspaceRepository } from './storage/repositories.js';
import { AssetPool } from './storage/asset-pool.js';
import { TabSyncCoordinator } from './storage/tab-sync.js';

import { WebCryptoVault } from './security/crypto-vault.js';
import { PrismNetworkClient } from './adapters/network-client.js';
import { ConversationOrchestrator } from './engine/orchestrator.js';
import { PROJECT_TEMPLATES, applyProjectTemplate } from './presets/project-templates.js';

import { mountTransportBar } from './ui/transport-bar.js';
import { mountVirtualFeed } from './ui/virtual-feed.js';
import { mountSmartInput } from './ui/smart-input.js';
import { mountCommandPalette } from './ui/command-palette.js';
import { mountWorkbenchShell } from './ui/workbench-shell.js';

import { mountPatchbayPanel } from './ui/panels/patchbay-canvas.js';
import { mountPromptRackPanel } from './ui/panels/prompt-rack.js';
import { mountContextXrayPanel } from './ui/panels/context-xray.js';
import { mountWorkerIdePanel } from './ui/panels/worker-ide.js';
import { mountVaultPanel } from './ui/panels/vault-panel.js';
import { mountAssetBrowserPanel } from './ui/panels/asset-browser.js';
import { mountSelfCheckPanel } from './ui/panels/self-check.js';

function createBackgroundServices() {
  let schedulerWorker = null;
  let hooksWorker = null;
  const pendingTimers = new Map();
  const pendingHooks = new Map();

  if (typeof Worker !== 'undefined') {
    try {
      schedulerWorker = new Worker('./js/workers/queue-scheduler.worker.js');
      schedulerWorker.onmessage = (e) => {
        const { id } = e.data || {};
        const resolver = pendingTimers.get(id);
        if (resolver) {
          pendingTimers.delete(id);
          resolver();
        }
      };
    } catch {
      schedulerWorker = null;
    }

    try {
      hooksWorker = new Worker('./js/workers/hooks-sandbox.worker.js');
      hooksWorker.onmessage = (e) => {
        const { id, ok, result, error } = e.data || {};
        const entry = pendingHooks.get(id);
        if (entry) {
          pendingHooks.delete(id);
          if (ok) entry.resolve(result);
          else entry.reject(new Error(error || 'Ошибка выполнения хука'));
        }
      };
    } catch {
      hooksWorker = null;
    }
  }

  const delayFn = (ms, signal) => {
    if (!schedulerWorker) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }
    return new Promise((resolve) => {
      const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const onAbort = () => {
        pendingTimers.delete(id);
        schedulerWorker.postMessage({ type: 'cancel', id });
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      pendingTimers.set(id, () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
      schedulerWorker.postMessage({ type: 'delay', id, delayMs: ms });
    });
  };

  const hooksRunner = (hookCode, payload) => {
    if (!hooksWorker) {
      return Promise.resolve(payload.text ?? payload.userInput ?? '');
    }
    return new Promise((resolve, reject) => {
      const id = `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      pendingHooks.set(id, { resolve, reject });
      hooksWorker.postMessage({ id, code: hookCode, payload });
    });
  };

  return { delayFn, hooksRunner };
}

async function bootstrapPrism() {
  const bus = new TypedEventBus();
  const store = new StateStore(bus, {
    studio: null,
    workspace: null,
    workspaces: [],
    checkpoints: [],
    runtime: {
      kernelStatus: KERNEL_STATUS.IDLE,
      coreStatus: KERNEL_STATUS.IDLE,
      transportStatus: 'Direct',
      stepCount: 0,
      breakpointsEnabled: false,
      agentStatuses: {},
      sessionUsage: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedTokens: 0,
        actualTokens: 0,
        costUsd: 0
      }
    }
  });

  const commands = new CommandRegistry(bus);

  // Запрос постоянного хранения против очистки кэша браузером (ТЗ 10)
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }

  // 1. Хранилище и миграции (Этап P1)
  const idb = new IdbAdapter();
  await idb.open();
  await runSafeMigration(idb);

  const studioRepo = new StudioRepository(idb);
  const workspaceRepo = new WorkspaceRepository(idb);
  const assetPool = new AssetPool(idb);
  const vault = new WebCryptoVault(idb);
  await vault.init();

  const tabSync = new TabSyncCoordinator({
    onRemoteChange: async () => {
      const freshRooms = await workspaceRepo.list();
      store.set('workspaces', freshRooms);
    }
  });

  let studio = await studioRepo.loadStudio();
  let workspaces = await workspaceRepo.list();

  if (workspaces.length === 0) {
    const initialRoom = applyProjectTemplate('demo-sandbox', studio);
    await workspaceRepo.save(initialRoom);
    studio = await studioRepo.saveStudio({ ...studio, activeRoomId: initialRoom.id });
    workspaces = [initialRoom];
  }

  const activeWorkspace =
    workspaces.find((w) => w.id === studio.activeRoomId) || workspaces[0];

  store.set('studio', studio);
  store.set('workspaces', workspaces);
  store.set('workspace', activeWorkspace);

  // 2. Сетевой клиент и Оркестратор (Этап P2-P3)
  const networkClient = new PrismNetworkClient({
    vault,
    bus,
    getEgressAllowlist: () => store.get('studio')?.egressAllowlist || []
  });

  bus.on(CORE_EVENTS.TRANSPORT_STATUS_CHANGED, ({ status }) => {
    const rt = store.get('runtime') || {};
    store.set('runtime', { ...rt, transportStatus: status });
  });

  const { delayFn, hooksRunner } = createBackgroundServices();

  const orchestrator = new ConversationOrchestrator({
    bus,
    store,
    networkClient,
    workspaceRepo,
    hooksRunner,
    delayFn
  });

  const modules = new ModuleRegistry({
    bus,
    store,
    commands,
    orchestrator,
    studioRepo,
    workspaceRepo,
    assetPool,
    vault,
    networkClient,
    tabSync
  });

  // 3. Регистрация всех 7 модульных панелей DAW/IDE (ADR-03)
  const panelDefinitions = [
    { id: 'panel-patchbay', name: 'Граф / Правила', icon: '🔀', mount: mountPatchbayPanel },
    { id: 'panel-prompt-rack', name: 'Prompt Rack', icon: '🎛️', mount: mountPromptRackPanel },
    { id: 'panel-context-xray', name: 'Рентген / Память', icon: '🔬', mount: mountContextXrayPanel },
    { id: 'panel-assets', name: 'Файлы', icon: '📁', mount: mountAssetBrowserPanel },
    { id: 'panel-worker-ide', name: 'Worker IDE', icon: '⚡', mount: mountWorkerIdePanel },
    { id: 'panel-vault', name: 'Провайдеры / Сейф', icon: '🔐', mount: mountVaultPanel },
    { id: 'panel-self-check', name: 'Трасса / Диагностика', icon: '🩺', mount: mountSelfCheckPanel }
  ];

  for (const def of panelDefinitions) {
    modules.registerModule({
      id: def.id,
      name: def.name,
      kind: 'panel',
      icon: def.icon,
      coreApiVersion: CORE_API_VERSION,
      mount: def.mount
    });
  }

  // 4. Регистрация команд с поддержкой Undo / Redo (ТЗ 3, 13)
  commands.register({
    id: 'studio.toggleMode',
    title: 'Переключить режим Simple / Pro (F10)',
    execute: async () => {
      const prevMode = store.get('studio')?.mode || 'simple';
      const nextMode = prevMode === 'pro' ? 'simple' : 'pro';
      const saved = await studioRepo.saveStudio({ mode: nextMode });
      store.set('studio', saved);
      return prevMode;
    },
    undo: async (prevMode) => {
      if (!prevMode) return;
      const saved = await studioRepo.saveStudio({ mode: prevMode });
      store.set('studio', saved);
    }
  });

  commands.register({
    id: 'queue.play',
    title: 'Очередь: Продолжить (Play)',
    execute: () => orchestrator.play()
  });

  commands.register({
    id: 'queue.pause',
    title: 'Очередь: Пауза (Pause)',
    execute: () => orchestrator.pause()
  });

  commands.register({
    id: 'queue.step',
    title: 'Очередь: Один шаг (Step)',
    execute: () => orchestrator.step()
  });

  commands.register({
    id: 'queue.stop',
    title: 'Очередь: Мгновенная остановка (Stop)',
    execute: () => orchestrator.stop()
  });

  // 5. Монтирование интерфейса DAW/IDE
  const rootEl = document.getElementById('prism-app') || document.body;
  const shell = mountWorkbenchShell({
    root: rootEl,
    store,
    commands,
    modules,
    studioRepo,
    workspaceRepo,
    templates: PROJECT_TEMPLATES,
    applyTemplate: applyProjectTemplate
  });

  mountTransportBar({
    container: document.getElementById('prism-transport'),
    store,
    orchestrator,
    commands
  });

  mountVirtualFeed({
    container: document.getElementById('prism-feed'),
    store,
    orchestrator
  });

  mountSmartInput({
    container: document.getElementById('prism-input'),
    store,
    orchestrator,
    assetPool
  });

  const palette = mountCommandPalette({
    container: document.getElementById('prism-modal-backdrop'),
    commands
  });

  commands.register({
    id: 'ui.openCommandPalette',
    title: 'Открыть командную палитру (Ctrl+K)',
    execute: () => palette.open()
  });

  // Глобальные горячие клавиши (F10, Ctrl+K, Ctrl+Z, Ctrl+Y)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F10') {
      e.preventDefault();
      commands.execute('studio.toggleMode');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      palette.open();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        commands.undo();
      }
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        commands.redo();
      }
    }
  });

  // Экспонируем диагностический объект для самопроверки и E2E-тестов
  globalThis.__PRISM__ = {
    version: '1.0.0',
    bus,
    store,
    commands,
    modules,
    orchestrator,
    vault,
    shell
  };
}

bootstrapPrism().catch((err) => {
  console.error('[PRISM Fatal Bootstrap Error]:', err);
});
