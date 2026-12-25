/**
 * @fileoverview Главная точка входа и инициализации PRISM v1.0 (ТЗ 1–16).
 * @module app
 */

import { CORE_API_VERSION, CORE_STATUS } from './core/types.js';
import { TypedEventBus } from './core/event-bus.js';
import { StateStore } from './core/state-store.js';
import { CommandRegistry } from './core/command-registry.js';
import { ModuleRegistry } from './core/module-registry.js';

import { createStudioSchema } from './domain/schemas.js';
import { PrismIdbAdapter } from './storage/idb-adapter.js';
import { runIdbMigrations } from './storage/migrations.js';
import { StudioRepository, WorkspaceRepository } from './storage/repositories.js';
import { AssetPoolManager } from './storage/asset-pool.js';
import { TabSyncManager } from './storage/tab-sync.js';

import { WebCryptoVault } from './security/crypto-vault.js';
import { PrismNetworkClient } from './adapters/network-client.js';
import { ConversationOrchestrator } from './engine/orchestrator.js';
import { PROJECT_TEMPLATES, applyProjectTemplate } from './presets/project-templates.js';

import { mountWorkbenchShell } from './ui/workbench-shell.js';
import { mountTransportBar } from './ui/transport-bar.js';
import { mountVirtualFeed } from './ui/virtual-feed.js';
import { mountSmartInput } from './ui/smart-input.js';
import { mountCommandPalette } from './ui/command-palette.js';

import { mountPatchbayPanel } from './ui/panels/patchbay-canvas.js';
import { mountPromptRackPanel } from './ui/panels/prompt-rack.js';
import { mountContextXrayPanel } from './ui/panels/context-xray.js';
import { mountWorkerIdePanel } from './ui/panels/worker-ide.js';
import { mountVaultPanel } from './ui/panels/vault-panel.js';
import { mountAssetBrowserPanel } from './ui/panels/asset-browser.js';
import { mountSelfCheckPanel } from './ui/panels/self-check.js';

async function bootstrapPrism() {
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }

  const adapter = new PrismIdbAdapter();
  await adapter.open();
  await runIdbMigrations(adapter);

  const studioRepo = new StudioRepository(adapter);
  const workspaceRepo = new WorkspaceRepository(adapter);
  const assetPool = new AssetPoolManager(adapter);
  const vault = new WebCryptoVault(adapter);
  await vault.init();

  const bus = new TypedEventBus();
  const tabSync = new TabSyncManager({ bus });

  const savedStudio = await studioRepo.loadStudio();
  const initialStudio = createStudioSchema(savedStudio || {});

  const store = new StateStore(bus, {
    studio: initialStudio,
    workspace: null,
    runtime: {
      activeRunId: null,
      kernelStatus: CORE_STATUS.IDLE,
      coreStatus: CORE_STATUS.IDLE,
      transportStatus: 'Direct',
      stepCount: 0,
      breakpointsEnabled: false,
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
  const modules = new ModuleRegistry({ bus, store, commands });

  // Фоновый планировщик таймеров очереди (Web Worker — ТЗ 13, 14)
  let schedulerWorker = null;
  const pendingDelays = new Map();
  try {
    schedulerWorker = new Worker('./js/workers/queue-scheduler.worker.js', { type: 'module' });
    schedulerWorker.onmessage = (e) => {
      const tid = e.data?.timerId ?? e.data?.id;
      const resolve = pendingDelays.get(tid);
      if (resolve) {
        pendingDelays.delete(tid);
        resolve();
      }
    };
  } catch {
    schedulerWorker = null;
  }

  const delayFn = (ms, signal) => {
    if (!schedulerWorker) {
      return new Promise((r) => setTimeout(r, ms));
    }
    return new Promise((resolve, reject) => {
      const timerId = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      pendingDelays.set(timerId, resolve);
      schedulerWorker.postMessage({ type: 'schedule', timerId, delayMs: ms });
      signal?.addEventListener(
        'abort',
        () => {
          pendingDelays.delete(timerId);
          schedulerWorker.postMessage({ type: 'cancel', timerId });
          reject(new DOMException('Отменено', 'AbortError'));
        },
        { once: true }
      );
    });
  };

  // Изолированный Web Worker для пользовательских Pre/Post-хуков (ТЗ 5, 11)
  let hooksWorker = null;
  const pendingHooks = new Map();
  try {
    hooksWorker = new Worker('./js/workers/hooks-sandbox.worker.js', { type: 'module' });
    hooksWorker.onmessage = (e) => {
      const reqId = e.data?.requestId ?? e.data?.id;
      const entry = pendingHooks.get(reqId);
      if (!entry) return;
      pendingHooks.delete(reqId);
      if (e.data.ok) entry.resolve(e.data.result);
      else entry.reject(new Error(e.data.error || 'Ошибка выполнения хука'));
    };
  } catch {
    hooksWorker = null;
  }

  const hooksRunner = (hookCode, payload) => {
    if (!hooksWorker) return Promise.resolve(payload);
    return new Promise((resolve, reject) => {
      const requestId = `h-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      pendingHooks.set(requestId, { resolve, reject });
      hooksWorker.postMessage({ requestId, hookCode, payload });
    });
  };

  const networkClient = new PrismNetworkClient({
    vault,
    bus,
    getEgressAllowlist: () => store.get('studio')?.egressAllowlist || [],
    onTransportStatus: (status) => {
      const rt = store.get('runtime') || {};
      store.set('runtime', { ...rt, transportStatus: status });
    }
  });

  const orchestrator = new ConversationOrchestrator({
    store,
    bus,
    networkClient,
    workspaceRepo,
    hooksRunner,
    delayFn
  });

  // Загрузка активной комнаты или применение демо-шаблона при первом запуске (D-24)
  const rooms = await workspaceRepo.list();
  let activeWorkspace = rooms.find((r) => r.id === initialStudio.activeRoomId) || rooms[0] || null;
  if (!activeWorkspace) {
    const applied = applyProjectTemplate(store, 'demo-sandbox');
    activeWorkspace = applied.workspace;
    await workspaceRepo.save(activeWorkspace);
    await studioRepo.saveStudio(store.get('studio'));
  } else {
    store.set('workspace', activeWorkspace);
  }

  // Регистрация всех 7 модульных UI-панелей через registerModule (ТЗ 3, 13)
  const panelDeps = { store, bus, commands, orchestrator, studioRepo, workspaceRepo, assetPool, vault, networkClient };

  modules.registerModule({
    id: 'panel-patchbay',
    name: 'Patchbay / Граф',
    kind: 'panel',
    icon: '🔀',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountPatchbayPanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-prompt-rack',
    name: 'Prompt Rack',
    kind: 'panel',
    icon: '🎛',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountPromptRackPanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-context-xray',
    name: 'Context X-Ray',
    kind: 'panel',
    icon: '🔬',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountContextXrayPanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-worker-ide',
    name: 'Worker IDE',
    kind: 'panel',
    icon: '⚡',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountWorkerIdePanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-vault',
    name: 'Провайдеры и Сейф',
    kind: 'panel',
    icon: '🔐',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountVaultPanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-assets',
    name: 'Пул файлов',
    kind: 'panel',
    icon: '📁',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountAssetBrowserPanel({ ...panelDeps, container, signal: ctx.signal })
  });

  modules.registerModule({
    id: 'panel-self-check',
    name: 'Диагностика / Trace',
    kind: 'panel',
    icon: '🩺',
    coreApiVersion: CORE_API_VERSION,
    mount: (container, ctx) => mountSelfCheckPanel({ ...panelDeps, modules, container, signal: ctx.signal })
  });

  // Регистрация команд Command Palette с поддержкой Undo/Redo (D-25, D-30)
  commands.register({
    id: 'studio.toggleMode',
    title: 'Переключить режим Simple ↔ Pro (F10)',
    shortcut: 'F10',
    execute: async () => {
      const st = store.get('studio') || {};
      const prevMode = st.mode || 'simple';
      const nextMode = prevMode === 'pro' ? 'simple' : 'pro';
      const updated = { ...st, mode: nextMode };
      store.set('studio', updated);
      await studioRepo.saveStudio(updated);
      return prevMode;
    },
    undo: async (prevMode) => {
      const st = store.get('studio') || {};
      const updated = { ...st, mode: prevMode || 'simple' };
      store.set('studio', updated);
      await studioRepo.saveStudio(updated);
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
    title: 'Очередь: Остановить (Stop)',
    execute: () => orchestrator.stop()
  });

  const palette = mountCommandPalette({
    container: document.getElementById('prism-command-palette'),
    commands
  });

  commands.register({
    id: 'ui.openCommandPalette',
    title: 'Открыть командную палитру (Ctrl+K)',
    shortcut: 'Ctrl+K',
    execute: () => palette.open()
  });

  const shell = mountWorkbenchShell({
    root: document.getElementById('prism-app'),
    store,
    commands,
    modules,
    studioRepo,
    workspaceRepo,
    templates: PROJECT_TEMPLATES,
    applyTemplate: applyProjectTemplate
  });

  commands.register({
    id: 'ui.openTemplates',
    title: 'Выбрать стартовый шаблон комнаты',
    execute: () => shell.openTemplatesModal()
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

  globalThis.__PRISM__ = {
    version: CORE_API_VERSION,
    store,
    bus,
    commands,
    modules,
    orchestrator,
    vault,
    tabSync
  };
}

bootstrapPrism().catch((err) => {
  console.error('[PRISM] Ошибка инициализации:', err);
});
