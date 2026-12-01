import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { presetQuote, sampleCatalog } from './helpers/catalog.mjs';
const editing = await loadDomain('src/app/quoteEditing.ts');
test('局部编辑仅合并目标字段，保留无关对象与旧字段冲突保护', () => {
  const input = presetQuote('project'), line = input.lines[0];
  const next = editing.applyQuoteEdit(input, { kind: 'field', lineId: line.id, field: 'quantity', before: line.quantity, value: '3' }, sampleCatalog());
  assert.equal(next.lines[0].quantity, '3'); assert.equal(next.lines[1], input.lines[1]); assert.equal(next.note, input.note);
  assert.throws(() => editing.applyQuoteEdit(next, { kind: 'field', lineId: line.id, field: 'quantity', before: line.quantity, value: '4' }, sampleCatalog()), /变化/);
  assert.throws(() => editing.applyQuoteEdit(input, { kind: 'field', lineId: line.id, field: 'quantity', before: line.quantity, value: '0' }, sampleCatalog()));
});
test('目录增删维护项目绑定，删除到空草稿仍可恢复', () => {
  let input = { ...presetQuote('project'), mode: 'project' }; input.projectItems = input.lines.map(line => ({ lineId: line.id, basis: line.unit === '人天' ? 'effort' : 'quantity', outcome: '', acceptance: '' })); const catalog = { ...sampleCatalog(), confirmed: true }, item = catalog.items.find(item => item.mode === 'project');
  const next = editing.applyQuoteEdit(input, { kind: 'add', catalogItemId: item.line.id }, catalog);
  assert.equal(next.lines.length, input.lines.length + 1); assert.equal(next.lines.at(-1).catalogItemId, item.line.id);
  assert.equal(next.projectItems.at(-1).lineId, next.lines.at(-1).id);
  while (input.lines.length) input = editing.applyQuoteEdit(input, { kind: 'remove', lineId: input.lines[0].id, before: JSON.stringify(input.lines[0]) }, catalog);
  assert.deepEqual(input.lines, []); assert.deepEqual(input.projectItems, []);
  assert.equal(editing.applyQuoteEdit(input, { kind: 'add', catalogItemId: item.line.id }, catalog).lines.length, 1);
});
test('局部AI建议拒绝跨行、整单变更和隐藏多方案，不静默过滤', () => {
  const target = { kind: 'line', lineId: 'chosen' };
  editing.assertLocalProposal({ changes: [{ action: 'update', lineId: 'chosen', description: '补充' }] }, target);
  for (const proposal of [{ changes: [{ action: 'remove', lineId: 'other' }] }, { changes: [{ action: 'update', lineId: 'chosen', quantity: '4' }], note: '顺带修改' }, { alternatives: [] }, { lines: [] }]) assert.throws(() => editing.assertLocalProposal(proposal, target), /范围/);
  editing.assertLocalProposal({ note: '润色' }, { kind: 'field', field: 'note' });
  assert.throws(() => editing.assertLocalProposal({ note: '润色', tax: '6' }, { kind: 'field', field: 'note' }), /范围/);
  editing.assertLocalProposal({ changes: [{ action: 'add', catalogItemId: 'real', quantity: '1' }] }, { kind: 'add' });
  assert.throws(() => editing.assertLocalProposal({ changes: [{ action: 'remove', lineId: 'chosen' }] }, { kind: 'add' }), /范围/);
});
test('原处编辑拒绝超过NativeDOM事件容量的长条款，原文不截断', () => {
  const input = presetQuote('project'); input.note = '完整条款'.repeat(1200);
  assert.throws(() => editing.applyQuoteEdit(input, { kind: 'field', field: 'note', before: input.note, value: input.note.slice(0, 4096) }, sampleCatalog()), /完整编辑器/);
  assert.equal(input.note.length, 4800);
});
test('客户反馈目标以行作锚点，允许同份关联明细和条款，不准隐含创建另份报价', () => {
  const target = { kind: 'task', anchor: { kind: 'line', lineId: 'hq' } };
  const patch = { changes: [{ action: 'remove', lineId: 'branch' }, { action: 'remove', lineId: 'travel' }, { action: 'add', catalogItemId: 'online', quantity: '2' }], delivery: '仅总部，线上培训2场', exclusions: '分公司第二期另行确认' };
  assert.doesNotThrow(() => editing.assertLocalProposal(patch, target));
  for (const key of ['initial', 'alternatives', 'companion']) assert.throws(() => editing.assertLocalProposal({ ...patch, [key]: {} }, target), /当前报价/);
  assert.equal(editing.taskProposalPending({ ...patch, questions: ['线上培训需要几场？'] }), true);
  assert.equal(editing.taskProposalPending({ ...patch, checks: [{ status: 'pending' }] }), true);
  assert.equal(editing.taskProposalPending({ ...patch, checks: [{ status: 'pass' }] }), false);
});
