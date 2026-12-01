import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { input } from './helpers/platform.mjs';
const { DraftStore } = await loadDomain('src/server/draft-store.ts');
const { createDraftQueue } = await loadDomain('src/app/draftQueue.ts');

test('可信成员 KV 草稿保留未完成数值；隔离读取、7天 TTL、伪造成员和额外字段拒绝', async () => {
  const values = new Map(), writes = [];
  let member = 'member_a';
  const store = new DraftStore({ memberId: () => member, kv: { get: async key => values.get(key) ?? null, set: async (key, value, options) => { values.set(key, value); writes.push({ key, value, options }); } } });
  const unfinished = input(); unfinished.lines[0].quantity = ''; unfinished.lines[0].price = '-';
  const payload = { input: unfinished, sourceId: '', opportunityId: '' };
  const saved = await store.put(payload);
  assert.equal((await store.get()).input.lines[0].quantity, '');
  assert.equal(saved.input.lines[0].price, '-');
  assert.equal(writes[0].options.ttlInSeconds, 604800);
  assert.equal(writes[0].key, 'quote_draft_v1:member_a');
  member = 'member_b'; assert.equal(await store.get(), null);
  await assert.rejects(() => store.put({ ...payload, memberId: 'member_a' }), /格式/);
  await assert.rejects(() => store.put({ ...payload, input: { ...unfinished, token: 'secret' } }), /格式/);
  assert.equal(writes.length, 1);
});

test('KV 外层转义后的桥接预算单独校验，不通过半填写校验偷存任意对象', async () => {
  const store = new DraftStore({ memberId: () => 'a', kv: { get: async () => null, set: async () => assert.fail('不能写超预算草稿') } });
  const value = input(); value.delivery = '"'.repeat(12000); value.note = '"'.repeat(12000); value.warranty = '"'.repeat(12000);
  await assert.rejects(() => store.put({ input: value, sourceId: '', opportunityId: '' }), /容量/);
  await assert.rejects(() => store.put({ input: { ...input(), lines: [{ ...input().lines[0], constructor: 'x' }] }, sourceId: '', opportunityId: '' }), /格式/);
});

test('单页面串行写入且合并排队修改，旧请求不得在新请求之后覆盖', async () => {
  const calls = [], releases = [];
  const queue = createDraftQueue(payload => new Promise(resolve => { calls.push(payload); releases.push(() => resolve({ schemaVersion: 1, ...payload, updatedAt: new Date().toISOString() })); }));
  const payload = n => ({ input: { ...input(), title: `草稿${n}` }, sourceId: '', opportunityId: '' });
  const a = queue(payload(1)), b = queue(payload(2)), c = queue(payload(3));
  assert.deepEqual(calls.map(call => call.input.title), ['草稿1']);
  releases.shift()(); await a;
  assert.deepEqual(calls.map(call => call.input.title), ['草稿1', '草稿3']);
  releases.shift()(); assert.equal((await b).input.title, '草稿3'); assert.equal((await c).input.title, '草稿3');
});

test('损坏 KV 根值、额外字段和过期草稿有明确失败，不返回伪恢复结果', async () => {
  let serialized = 'null';
  const store = new DraftStore({ memberId: () => 'a', kv: { get: async () => serialized, set: async () => {} } });
  await assert.rejects(() => store.get(), /损坏/);
  serialized = JSON.stringify({ schemaVersion: 1, input: input(), sourceId: '', opportunityId: '', updatedAt: new Date().toISOString(), token: 'x' });
  await assert.rejects(() => store.get(), /格式/);
  serialized = JSON.stringify({ schemaVersion: 1, input: input(), sourceId: '', opportunityId: '', updatedAt: '2020-01-01T00:00:00Z' });
  assert.equal(await store.get(), null);
});


test('临时草稿往返保留同方案对话分区，旧草稿兼容且畸形分区拒绝', async () => {
  const values = new Map();
  const store = new DraftStore({ memberId: () => 'member_a', kv: { get: async key => values.get(key) ?? null, set: async (key, value) => values.set(key, value) } });
  const payload = { input: input(), sourceId: '', opportunityId: '', conversationScenario: 'quote:scenario-a' };
  await store.put(payload); assert.equal((await store.get()).conversationScenario, payload.conversationScenario);
  for (const value of ['product:main', 'quote:', `quote:${'x'.repeat(59)}`, 1, null]) await assert.rejects(() => store.put({ ...payload, conversationScenario: value }), /格式/);
  const { conversationScenario, ...legacy } = payload;
  await store.put(legacy); assert.equal(Object.hasOwn(await store.get(), 'conversationScenario'), false);
});

test('新版目录来源在候选与工作草稿往返保留，半份引用或畸形版本仍拒绝', async () => {
  const values = new Map(), store = new DraftStore({ memberId: () => 'member_a', kv: { get: async key => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); } } }, `plan_${'a'.repeat(32)}`);
  const value = input(); Object.assign(value.lines[0], { catalogItemId: 'catalog_1', catalogRecordId: 'price_1', catalogRevision: 3 });
  await store.put({ input: value, sourceId: '', opportunityId: '' });
  assert.equal((await store.get()).input.lines[0].catalogRecordId, 'price_1');
  assert.equal((await store.get()).input.lines[0].catalogRevision, 3);
  for (const change of [{ catalogRevision: undefined }, { catalogRecordId: undefined }, { catalogRevision: 0 }, { catalogRevision: '3' }, { catalogRecordId: '../price' }]) {
    await assert.rejects(() => store.put({ input: { ...value, lines: [{ ...value.lines[0], ...change }] }, sourceId: '', opportunityId: '' }), /格式/);
  }
});
