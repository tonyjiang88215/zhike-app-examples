import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { sampleCatalog } from './helpers/catalog.mjs';

test('首次候选只从明确模式和真实目录生成，未确认输入不变且内部种子不能由模型注入', async () => {
  const proposals = await loadDomain('src/domain/quote-proposals.ts');
  const catalog = { ...sampleCatalog(), confirmed: true }, item = catalog.items.find(item => item.mode === 'project');
  const basis = { scenario: 'quote:initial', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  const raw = { basis, initial: { mode: 'project', currency: 'CNY', patch: { changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2' }] } } };
  const proposal = proposals.validateProposal(raw);
  assert.throws(() => proposals.initialInput(proposal, catalog, () => 'one'));
  proposal.preparedAt = '2026-10-16T00:00:00.000Z';
  const input = proposals.initialInput(proposals.validateProposal(proposal, true), catalog, () => 'one');
  assert.equal(input.mode, 'project'); assert.equal(input.lines[0].catalogItemId, item.line.id);
  assert.equal(input.lines[0].quantity, '2'); assert.equal(input.lines[0].price, item.line.price);
  assert.throws(() => proposals.validateProposal(proposal));
  assert.throws(() => proposals.validateProposal({ ...raw, note: '混入调整' }));
  assert.throws(() => proposals.validateProposal({ ...raw, alternatives: [] }));
  assert.throws(() => proposals.initialInput({ ...proposal, initial: { ...raw.initial, patch: { changes: [{ action: 'add', catalogItemId: 'fake', quantity: '2' }] } } }, catalog, () => 'one'));
});

test('需求准备独立于草稿，版本更新与成员隔离拒绝旧采用，失败重试依据有界', async () => {
  const { PreparationStore, preparationHash } = await loadDomain('src/server/preparation-store.ts');
  let member = 'member_a'; const values = new Map();
  const store = new PreparationStore({ memberId: () => member, kv: { get: async key => values.get(key) ?? null, set: async (key, value) => values.set(key, value) } });
  const first = await store.begin('quote:first', '', null);
  assert.equal((await store.get()).scenario, 'quote:first');
  const next = await store.advance('quote:first'); assert.notEqual(next.revision, first.revision);
  await assert.rejects(() => store.reserve(first, 'request', 'a'.repeat(64), 'b'.repeat(64), null));
  const reserved = await store.reserve(next, 'request', 'a'.repeat(64), 'b'.repeat(64), null);
  assert.equal(reserved.adoption.targetHash, 'b'.repeat(64));
  assert.equal([...values.keys()].some(key => key.startsWith('quote_draft_v1:')), false);
  member = 'member_b'; assert.equal(await store.get(), null);
  await assert.rejects(() => store.reserve(next, 'request', 'a'.repeat(64), 'b'.repeat(64), null));
  member = 'member_a'; await store.advance('quote:first');
  await assert.rejects(() => store.reserve(reserved, 'request', 'a'.repeat(64), 'b'.repeat(64), null));
  assert.notEqual(await preparationHash({ scenario: 'quote:first', revision: 'a' }), await preparationHash({ scenario: 'quote:first', revision: 'b' }));
});


test('首份报价漏填名称时从已选内容兜底，显式名称保留且计价输入不变', async () => {
  const { initialInput } = await loadDomain('src/domain/quote-proposals.ts');
  const catalog = { ...sampleCatalog(), confirmed: true };
  const items = catalog.items.filter(item => item.mode === 'project');
  const basis = { scenario: 'quote:naming', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  const make = title => ({ basis, preparedAt: '2026-10-20T00:00:00.000Z', initial: { mode: 'project', currency: 'CNY', patch: { ...(title === undefined ? {} : { title }), changes: items.map(item => ({ action: 'add', catalogItemId: item.line.id, quantity: '2' })) } } });
  let sequence = 0;
  const generated = initialInput(make(), catalog, () => `line_${sequence++}`);
  assert.ok(generated.title.includes(items[0].line.name), '兜底须指向实际报价内容，而不是计价模式');
  assert.ok(generated.title.includes('报价')); assert.ok(generated.title.length <= 160);
  const named = initialInput(make('华诚总部接口改造一期'), catalog, () => `line_${sequence++}`);
  assert.equal(named.title, '华诚总部接口改造一期', '用户或AI已提供的名称不被兜底覆盖或加后缀');
  assert.deepEqual(generated.lines.map(({ id, ...line }) => line), named.lines.map(({ id, ...line }) => line));
  assert.equal(generated.tax, named.tax); assert.deepEqual(generated.payments, named.payments);
  assert.equal(make().initial.patch.title, undefined, '兜底不改原始建议');
});
