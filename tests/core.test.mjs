import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_API_VERSION } from '../js/core/types.js';
import { TypedEventBus } from '../js/core/event-bus.js';
import { StateStore } from '../js/core/state-store.js';
import { CommandRegistry } from '../js/core/command-registry.js';
import { ModuleRegistry } from '../js/core/module-registry.js';

test('TypedEventBus: подписка, изоляция ошибок и AbortSignal', () => {
  const bus = new TypedEventBus();
  const ac = new AbortController();
  let received = 0;

  bus.on('ping', () => {
    throw new Error('Ошибка слушателя не должна ломать шину');
  });
  bus.on('ping', (p) => {
    received += p.val;
  }, { signal: ac.signal });

  bus.emit('ping', { val: 10 });
  assert.equal(received, 10);

  ac.abort();
  bus.emit('ping', { val: 5 });
  assert.equal(received, 10);
});

test('StateStore: set/get по пути, watch, snapshot и restore', () => {
  const bus = new TypedEventBus();
  const store = new StateStore(bus, { studio: { mode: 'simple' }, count: 0 });
  let watched = 0;
  store.watch('studio', () => { watched += 1; });

  store.set('studio.mode', 'pro');
  assert.equal(store.get('studio.mode'), 'pro');
  assert.equal(watched, 1);

  const snap = store.snapshot();
  store.set('studio.mode', 'simple');
  store.restore(snap);
  assert.equal(store.get('studio.mode'), 'pro');
});

test('CommandRegistry: синхронный и асинхронный Undo/Redo', async () => {
  const bus = new TypedEventBus();
  const commands = new CommandRegistry(bus);
  let mode = 'simple';

  commands.register({
    id: 'toggle',
    title: 'Toggle',
    execute: async () => {
      const prev = mode;
      mode = mode === 'simple' ? 'pro' : 'simple';
      return prev;
    },
    undo: async (prev) => {
      mode = prev;
    }
  });

  await commands.execute('toggle');
  assert.equal(mode, 'pro');
  await commands.undo();
  assert.equal(mode, 'simple');
  await commands.redo();
  assert.equal(mode, 'pro');
});

test('ModuleRegistry: проверка версии Core API и статус ошибки при сбое', () => {
  const bus = new TypedEventBus();
  const store = new StateStore(bus, {});
  const commands = new CommandRegistry(bus);
  const registry = new ModuleRegistry({ bus, store, commands });

  assert.throws(() => {
    registry.registerModule({
      id: 'bad-ver',
      name: 'Bad',
      kind: 'panel',
      coreApiVersion: '9.9',
      mount: () => {}
    });
  });

  registry.registerModule({
    id: 'broken-panel',
    name: 'Broken',
    kind: 'panel',
    coreApiVersion: CORE_API_VERSION,
    mount: () => {
      throw new Error('Сбой монтирования');
    }
  });

  registry.mountModule('broken-panel', null);
  const list = registry.getModulesByKind('panel');
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'error');
});
