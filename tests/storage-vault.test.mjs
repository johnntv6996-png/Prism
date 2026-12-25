import test from 'node:test';
import assert from 'node:assert/strict';
import { IdbAdapter, STORAGE_DOMAINS } from '../js/storage/idb-adapter.js';
import { runSafeMigration, restoreFromRecoverySlot } from '../js/storage/migrations.js';
import { WorkspaceRepository } from '../js/storage/repositories.js';
import { AssetPool } from '../js/storage/asset-pool.js';
import { WebCryptoVault } from '../js/security/crypto-vault.js';

test('IndexedDB миграции со снимком отката recovery_slot', async () => {
  const adapter = new IdbAdapter();
  await adapter.open();
  await adapter.put(STORAGE_DOMAINS.WORKSPACES, { id: 'w1', name: 'Комната 1' });

  const res1 = await runSafeMigration(adapter);
  assert.equal(res1.migrated, true);
  assert.equal(res1.version, 2);

  const res2 = await runSafeMigration(adapter);
  assert.equal(res2.migrated, false);

  await adapter.put(STORAGE_DOMAINS.WORKSPACES, { id: 'w2', name: 'Комната 2' });
  await restoreFromRecoverySlot(adapter);
  const rooms = await adapter.getAll(STORAGE_DOMAINS.WORKSPACES);
  assert.equal(rooms.length, 1);
});

test('WorkspaceRepository: изоляция приватной комнаты Ephemeral Room', async () => {
  const adapter = new IdbAdapter();
  await adapter.open();
  const repo = new WorkspaceRepository(adapter);

  await repo.save({ id: 'pub-1', name: 'Обычная' });
  await repo.save({ id: 'eph-1', name: 'Приватная', ephemeral: true });

  const allVisible = await repo.list();
  assert.equal(allVisible.length, 2);
  const onDisk = await adapter.getAll(STORAGE_DOMAINS.WORKSPACES);
  assert.equal(onDisk.length, 1);
});

test('AssetPool: дедупликация по SHA-256 и Vacuum', async () => {
  const adapter = new IdbAdapter();
  await adapter.open();
  const pool = new AssetPool(adapter);
  const bytes = new TextEncoder().encode('hello prism');

  const a1 = await pool.putAsset({ name: 'a.txt', mimeType: 'text/plain', data: bytes });
  const a2 = await pool.putAsset({ name: 'b.txt', mimeType: 'text/plain', data: bytes });
  assert.equal(a1.sha256, a2.sha256);
  assert.equal(a2.deduplicated, true);

  const vac = await pool.vacuum(new Set());
  assert.equal(vac.removedCount, 1);
});

test('WebCryptoVault: шифрование AES-GCM, блокировка и Panic Wipe', async () => {
  const adapter = new IdbAdapter();
  await adapter.open();
  const vault = new WebCryptoVault(adapter, { autoLockMs: 0 });
  await vault.init();

  await vault.setSecret('p1', 'sk-secret-1234567890');
  await vault.enableMasterPassword('pass1234');
  vault.lock();
  assert.equal(vault.getSecret('p1'), null);

  await assert.rejects(() => vault.unlock('wrong'));
  await vault.unlock('pass1234');
  assert.equal(vault.getSecret('p1'), 'sk-secret-1234567890');

  await vault.panicWipe();
  assert.equal(vault.getSecret('p1'), null);
  const records = await adapter.getAll(STORAGE_DOMAINS.VAULT_SECRETS);
  assert.equal(records.length, 0);
});
