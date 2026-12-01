import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { presetQuote } from './helpers/catalog.mjs';

test('配套草稿显式发布后独立恢复，旧无目标写入与其他成员不能覆盖', async () => {
  const { TaskDraftStore } = await loadDomain('src/server/task-drafts.ts');
  const { DraftStore } = await loadDomain('src/server/draft-store.ts');
  const values = new Map(); let member = 'member_a';
  const ports = { memberId: () => member, kv: { get: async key => values.get(key) ?? null, set: async (key, value) => values.set(key, value), delete: async key => values.delete(key) } };
  const legacy = new DraftStore(ports), store = new TaskDraftStore(ports);
  const a = await legacy.put({ input: presetQuote('project'), sourceId: '', opportunityId: 'opp_1', conversationScenario: 'quote:task' });
  const bInput = { ...presetQuote('recurring'), mode: 'recurring' };
  const task = await store.create(a, bInput, '一年运维', 'create-one');
  assert.equal(task.quotes.length, 2); assert.notEqual(task.quotes[0].id, task.quotes[1].id);
  assert.equal((await store.get(task.quotes[0].id, task.scenario)).input.title, a.input.title);
  const b = await store.get(task.quotes[1].id, task.scenario); b.input.lines[0].quantity = '2.'; b.input.title = '';
  const { schemaVersion, updatedAt, ...payload } = b; await store.put(payload); assert.equal((await store.get(b.quoteId, task.scenario)).input.lines[0].quantity, '2.'); assert.equal((await store.get(b.quoteId, task.scenario)).input.title, ''); assert.equal((await store.task()).quotes.find(ref => ref.id === b.quoteId).name, '未命名报价');
  assert.deepEqual((await store.get(task.quotes[0].id, task.scenario)).input, a.input);
  assert.equal((await store.create(a, bInput, '一年运维', 'create-one')).quotes.length, 2);
  await assert.rejects(() => store.put({ input: a.input, sourceId: a.sourceId, opportunityId: a.opportunityId, conversationScenario: a.conversationScenario }), /目标|身份/);
  member = 'member_b'; assert.equal(await store.task(), null); await assert.rejects(() => store.get(b.quoteId, task.scenario), /任务|报价/);
});

test('配套发布失败保留原任务，重试只发布一次且超三份拒绝', async () => {
  const { TaskDraftStore } = await loadDomain('src/server/task-drafts.ts');
  const { DraftStore } = await loadDomain('src/server/draft-store.ts');
  const values = new Map(); let fail = true;
  const ports = { memberId: () => 'member_a', kv: { get: async key => values.get(key) ?? null, set: async (key, value) => { if (fail && key.startsWith('quote_task_v1:')) throw new Error('publish-failed'); values.set(key, value); }, delete: async key => values.delete(key) } };
  const store = new TaskDraftStore(ports), a = await new DraftStore(ports).put({ input: presetQuote('project'), sourceId: '', opportunityId: 'opp_1', conversationScenario: 'quote:task' });
  await assert.rejects(() => store.create(a, presetQuote('recurring'), '运维', 'create-one'), /publish-failed/);
  assert.equal(await store.task(), null);
  fail = false; const task = await store.create(a, presetQuote('recurring'), '运维', 'create-one');
  await store.create(await store.get(task.activeId, task.scenario), presetQuote('project'), '培训', 'create-two');
  await assert.rejects(async () => store.create(await store.get(task.activeId, task.scenario), presetQuote('project'), '第四份', 'create-three'), /3份/);
  assert.equal((await store.task()).quotes.length, 3);
  await assert.rejects(() => store.get('foreign', 'quote:other'), /任务|报价/);
});

test('首次关联商机先写独立副本再发布，失败时两份仍可按原未关联任务读取', async () => {
  const { TaskDraftStore } = await loadDomain('src/server/task-drafts.ts');
  const { DraftStore } = await loadDomain('src/server/draft-store.ts');
  const values = new Map(); let fail = false;
  const ports = { memberId: () => 'member_a', kv: { get: async key => values.get(key) ?? null, set: async (key, value) => { if (fail && key.startsWith('quote_task_v1:')) throw new Error('bind-publish-failed'); values.set(key, value); }, delete: async key => values.delete(key) } };
  const store = new TaskDraftStore(ports), a = await new DraftStore(ports).put({ input: presetQuote('project'), sourceId: '', opportunityId: '', conversationScenario: 'quote:unbound' });
  const task = await store.create(a, presetQuote('recurring'), '运维', 'create-one');
  fail = true; await assert.rejects(() => store.bindOpportunity(task.scenario, 'opp_1'), /bind-publish-failed/);
  for (const ref of task.quotes) assert.equal((await store.get(ref.id, task.scenario)).opportunityId, '');
  fail = false; await store.bindOpportunity(task.scenario, 'opp_1');
  for (const ref of task.quotes) assert.equal((await store.get(ref.id, task.scenario)).opportunityId, 'opp_1');
  await assert.rejects(() => store.bindOpportunity(task.scenario, 'opp_other'), /商机/);
});

test('不同工作报价的排队写入不能合并丢失，只合并同目标最新值', async () => {
  const { createDraftQueue } = await loadDomain('src/app/draftQueue.ts');
  const calls = [], releases = [];
  const queue = createDraftQueue(payload => new Promise(resolve => { calls.push(payload); releases.push(() => resolve({ schemaVersion: 1, ...payload, updatedAt: new Date().toISOString() })); }));
  const payload = (id, title) => ({ quoteId: id, conversationScenario: 'quote:task', input: { ...presetQuote('project'), title }, sourceId: '', opportunityId: '' });
  const a = queue(payload('a', 'A1')), b = queue(payload('b', 'B1')), c = queue(payload('a', 'A2')), d = queue(payload('b', 'B2'));
  releases.shift()(); await a; assert.equal(calls[1].input.title, 'B2');
  releases.shift()(); await b; await d; assert.equal(calls[2].input.title, 'A2');
  releases.shift()(); await c; assert.equal(calls.length, 3);
});
