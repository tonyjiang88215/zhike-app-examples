import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotFixture } from './helpers/snapshot-fixture.mjs';
import { buildSnapshotRows } from '../src/server/customer-operations/snapshot-model.ts';

async function activate(fixture) {
  await fixture.store.configure('source1', fixture.revision());
  const start = await fixture.store.begin();
  for (let index = 0; index < 4; index++) await fixture.store.step(start.refresh.id);
  return fixture.state().active;
}
test('按客户导入与独立两轮回读后才启用，切换前保留旧批次且不写 CRM/ERP', async () => {
  const f = snapshotFixture(), first = await activate(f);
  assert.equal(Object.keys(first.captures).length, 2); assert.equal(f.state().refresh.status, 'complete');
  const start = await f.store.begin(); await f.store.step(start.refresh.id);
  assert.equal(f.state().active.id, first.id); assert.equal(f.state().refresh.phase, 'collect');
  await f.store.step(start.refresh.id); assert.equal(f.state().refresh.phase, 'verify'); assert.equal(f.state().active.id, first.id);
  await f.store.step(start.refresh.id); assert.equal(f.state().active.id, first.id);
  await f.store.step(start.refresh.id); assert.equal(f.state().previous.id, first.id); assert.notEqual(f.state().active.id, first.id);
  assert.equal(f.calls.filter(call => call[0] === 'erp').length, 4);
  assert.equal(f.calls.some(call => ['delete', 'note', 'task', 'erp-write'].includes(call[0])), false);
});
test('中途失败可重开继续；授权与发布回读失败均不伪造成功', async () => {
  const f = snapshotFixture(), first = await activate(f), start = await f.store.begin();
  await f.store.step(start.refresh.id); f.control.failAccount = 'a2';
  await assert.rejects(f.store.step(start.refresh.id), /account_denied/); assert.equal(f.state().active.id, first.id); assert.equal(f.state().refresh.status, 'failed');
  f.control.failAccount = null; await f.store.step(start.refresh.id); await f.store.step(start.refresh.id); await f.store.step(start.refresh.id);
  assert.notEqual(f.state().active.id, first.id);
  const another = await f.store.begin(); f.control.admin = false;
  await assert.rejects(f.store.step(another.refresh.id), /administrator_required/); await assert.rejects(f.store.maintenance(), /administrator_required/);
});
test('发布响应丢失后独立回读恢复，不再次查 ERP、不重复写入', async () => {
  const f = snapshotFixture(); await f.store.configure('source1', 0); const start = await f.store.begin(); f.control.loseReceipt = true;
  await assert.rejects(f.store.step(start.refresh.id), /network_failed/);
  const writes = f.calls.filter(call => call[0] === 'publish').length, reads = f.calls.filter(call => call[0] === 'erp').length;
  await f.store.step(start.refresh.id);
  assert.equal(f.calls.filter(call => call[0] === 'publish').length, writes); assert.equal(f.calls.filter(call => call[0] === 'erp').length, reads);
  assert.equal(f.state().refresh.cursor, 1);
});
test('第二管理员、并发步骤、连接/配置/字段合同变化均被拒绝', async () => {
  const f = snapshotFixture(); await f.store.configure('source1', 0); const start = await f.store.begin();
  await assert.rejects(f.store.begin(), /exists/);
  f.control.member = 'm2'; await assert.rejects(f.store.step(start.refresh.id), /unavailable/); f.control.member = 'm1';
  for (const [key, value] of [['connection', 'connection:2'], ['configRevision', 2], ['schemaRevision', 2]]) { const old = f.control[key]; f.control[key] = value; await assert.rejects(f.store.step(start.refresh.id)); f.control[key] = old; }
  let release; const pending = new Promise(resolve => { release = resolve; }); f.control.beforeDataset = () => pending;
  const first = f.store.step(start.refresh.id);
  while (!f.calls.some(call => call[0] === 'erp')) await new Promise(resolve => setTimeout(resolve, 1));
  await assert.rejects(f.store.step(start.refresh.id), /busy/); release(); await first;
});
test('取消后旧请求迟到不能启用或覆盖后续批次；稳定合作 ID 不随刷新变化', async () => {
  const f = snapshotFixture(), active = await activate(f), start = await f.store.begin();
  let release; const pending = new Promise(resolve => { release = resolve; }); f.control.beforeDataset = () => pending;
  const late = f.store.step(start.refresh.id); while (f.calls.filter(call => call[0] === 'erp').length < 3) await new Promise(resolve => setTimeout(resolve, 1));
  await f.store.cancel(start.refresh.id); release(); await assert.rejects(late, /unavailable/);
  assert.equal(f.state().active.id, active.id); f.control.beforeDataset = null;
  const again = await f.store.begin(); for (let i = 0; i < 4; i++) await f.store.step(again.refresh.id);
  const projects = [...f.rows.values()].filter(row => row.kind === 'project');
  assert.equal(new Set(projects.filter(row => row.account_id === 'a1').map(row => row.entity_id)).size, 1);
  assert.equal(new Set(projects.filter(row => row.account_id === 'a1').map(row => row.capture_id)).size, 2);
});
test('候选被篡改或跨客、跨批次时，整批核验阻止指针切换', async () => {
  const f = snapshotFixture(), active = await activate(f), start = await f.store.begin();
  await f.store.step(start.refresh.id); await f.store.step(start.refresh.id);
  const row = [...f.rows.values()].find(item => item.batch_id === start.refresh.id && item.account_id === 'a1' && item.kind === 'contract'); row.amount = 999;
  await assert.rejects(f.store.step(start.refresh.id), /verification_failed/); assert.equal(f.state().active.id, active.id);
  const good = await buildSnapshotRows(f.dataset('a1'), { batchId: start.refresh.id, captureId: 'foreign-capture', originKey: 'org1', capturedAt: '2026-10-13T01:00:00.000Z' });
  good.forEach(item => f.rows.set(item.snapshot_key, item)); assert.equal(f.state().active.id, active.id);
});
