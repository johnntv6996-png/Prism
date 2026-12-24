/**
 * @fileoverview Unit & Contract тесты микроядра PRISM (Этап P0 — ТЗ 13, 15).
 * Запуск: `node --test tests/core.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { CommandRegistry } from '../js/core/command-registry.js';
import { TypedEventBus } from '../js/core/event-bus.js';
import { ModuleRegistry } from '../js/core/module-registry.js';
import { StateStore } from '../js/core/state-store.js';

test('EventBus: подписка, отписка по AbortSignal и изоляция ошибок обработчиков', () => {
  const bus = new TypedEventBus();
  const ac = new AbortController();
  const received = [];

  bus.on('test:event', () => {
    throw new Error('Сбой первого слушателя');
  });
  bus.on(
    'test:event',
    (payload) => {
      received.push(payload.value);
    },
    { signal: ac.signal }
  );

  bus.emit('test:event', { value: 42 });
  assert.deepEqual(received, [42]);

  ac.abort();
  bus.emit('test:event', { value: 99 });
  assert.deepEqual(received, [42]);
});

test('StateStore: точечная подписка watch и глубокие снимки snapshot/restore', () => {
  const store = new StateStore({
    studio: { mode: 'simple', theme: 'dark-studio' },
    workspace: { name: 'Комната 1', messages: [] }
  });

  let modeChanges = 0;
  store.watch('studio.mode', () => {
    modeChanges += 1;
  });

  const snap = store.snapshot();
  store.set('studio.mode', 'pro');
  store.set('workspace.name', 'Новое имя');

  assert.equal(modeChanges, 1);
  assert.equal(store.get('studio.mode'), 'pro');

  store.restore(snap);
  assert.equal(store.get('studio.mode'), 'simple');
  assert.equal(store.get('workspace.name'), 'Комната 1');
});

test('CommandRegistry: выполнение команд и Undo/Redo (Ctrl+Z / Ctrl+Y)', async () => {
  const bus = new TypedEventBus();
  const commands = new CommandRegistry(bus);
  let counter = 10;

  commands.register({
    id: 'counter.add',
    title: 'Прибавить 5',
    execute: () => {
      counter += 5;
      return counter;
    },
    undo: () => {
      counter -= 5;
    }
  });

  await commands.execute('counter.add');
  assert.equal(counter, 15);
  assert.equal(commands.canUndo, true);

  await commands.undo();
  assert.equal(counter, 10);
  assert.equal(commands.canRedo, true);

  await commands.redo();
  assert.equal(counter, 15);
});

test('ModuleRegistry: проверка контракта registerModule и несовместимости Core API', () => {
  const bus = new TypedEventBus();
  const store = new StateStore({});
  const commands = new CommandRegistry(bus);
  const registry = new ModuleRegistry({ bus, store, commands });

  assert.throws(() => {
    registry.registerModule({
      id: 'bad.module',
      name: 'Старый плагин',
      kind: 'panel',
      coreApiVersion: '9.9',
      mount: () => {}
    });
  }, /Несовместимая версия Core API/);

  const entry = registry.registerModule({
    id: 'good.panel',
    name: 'Валидная панель',
    kind: 'panel',
    coreApiVersion: '1.0',
    mount: () => {}
  });

  assert.equal(entry.id, 'good.panel');
  assert.equal(registry.getModulesByKind('panel').length, 1);
});
