/**
 * @fileoverview Тесты IndexedDB доменов, миграций, SHA-256 пула ассетов и Web Crypto Vault (Этап P1 — ТЗ 10, 11, 15).
 * Запуск: `node --test tests/storage-vault.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { WebCryptoVault } from '../js/security/crypto-vault.js';
import { AssetPoolManager } from '../js/storage/asset-pool.js';
import { PrismIdbAdapter } from '../js/storage/idb-adapter.js';
import { runIdbMigrations } from '../js/storage/migrations.js';
import { WorkspaceRepository } from '../js/storage/repositories.js';

test('IndexedDB + Миграции: сохранение снимка отката recovery_slot и изоляция Ephemeral Room', async () => {
  const db = new PrismIdbAdapter('test-prism-db');
  await db.open();
  const mig = await runIdbMigrations(db, 1);
  assert.equal(mig.toVersion, 1);

  const recovery = await db.get('studio_config', 'recovery_slot');
  assert.ok(recovery);

  const repo = new WorkspaceRepository(db);
  await repo.save({ id: 'ws-normal', name: 'Обычная комната', ephemeral: false });
  await repo.save({ id: 'ws-secret', name: 'Приватная комната', ephemeral: true });

  const all = await repo.list();
  assert.equal(all.length, 1);
  assert.equal(all[0].id, 'ws-normal');
});

test('AssetPoolManager: дедупликация файлов по SHA-256 и сборка мусора Vacuum', async () => {
  const db = new PrismIdbAdapter('test-assets-db');
  await db.open();
  const pool = new AssetPoolManager(db);

  const bytes = new TextEncoder().encode('const x = 123;');
  const first = await pool.storeAsset({ name: 'a.js', mimeType: 'text/javascript', data: bytes });
  const second = await pool.storeAsset({ name: 'b.js', mimeType: 'text/javascript', data: bytes });

  assert.equal(first.sha256, second.sha256);

  const removed = await pool.vacuum(new Set());
  assert.equal(removed, 1);
});

test('WebCryptoVault: AES-GCM 256-bit шифрование, блокировка и Panic Wipe', async () => {
  const db = new PrismIdbAdapter('test-vault-db');
  await db.open();
  const vault = new WebCryptoVault(db);
  await vault.init();

  await vault.setSecret('openai-key', 'sk-proj-secret123456');
  assert.equal(vault.getSecret('openai-key'), 'sk-proj-secret123456');

  await vault.enableMasterPassword('super-strong-pass');
  assert.equal(vault.isEncryptedMode, true);

  vault.lock();
  assert.equal(vault.isLocked, true);
  assert.equal(vault.getSecret('openai-key'), null);

  await assert.rejects(() => vault.unlock('wrong-pass'));
  await vault.unlock('super-strong-pass');
  assert.equal(vault.getSecret('openai-key'), 'sk-proj-secret123456');

  await vault.panicWipe();
  assert.equal(vault.listMaskedSecrets().length, 0);
});
