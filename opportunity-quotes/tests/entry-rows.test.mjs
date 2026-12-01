import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { input } from './helpers/platform.mjs';
const { editQuoteRows } = await loadDomain('src/app/quoteRows.ts');

test('批量编辑保留半输入、目录来源与项目成果；复制采用新行身份，原报价不变', () => {
  const original = input(); original.mode = 'project'; original.lines[0].quantity = '';
  original.lines[0].catalogItemId = 'catalog_a';
  original.projectItems = [{ lineId: original.lines[0].id, basis: 'effort', outcome: '成果', acceptance: '验收' }];
  const copied = editQuoteRows(original, [original.lines[0].id], { kind: 'copy' });
  assert.equal(copied.lines.length, 2); assert.notEqual(copied.lines[1].id, original.lines[0].id);
  assert.equal(copied.lines[1].quantity, ''); assert.equal(copied.lines[1].catalogItemId, 'catalog_a');
  assert.equal(copied.projectItems[1].lineId, copied.lines[1].id); assert.equal(copied.projectItems[1].outcome, '成果');
  assert.equal(original.lines.length, 1);
  const discounted = editQuoteRows(copied, [copied.lines[1].id], { kind: 'discount', value: '7.25' });
  assert.equal(discounted.lines[0].discount, original.lines[0].discount); assert.equal(discounted.lines[1].discount, '7.25');
  const removed = editQuoteRows(discounted, [discounted.lines[1].id], { kind: 'remove' });
  assert.equal(removed.projectItems.length, 1); assert.equal(removed.lines[0].quantity, '');
});

test('非法优惠、超出明细上限及过期选择拒绝，错误不能静默改变报价', () => {
  const value = input(), id = value.lines[0].id;
  assert.throws(() => editQuoteRows(value, [id], { kind: 'discount', value: '100.01' }), /优惠/);
  assert.throws(() => editQuoteRows(value, [id], { kind: 'discount', value: '' }), /优惠/);
  assert.throws(() => editQuoteRows(value, ['missing'], { kind: 'remove' }), /明细/);
  value.lines = Array.from({ length: 20 }, (_, index) => ({ ...value.lines[0], id: `line_${index}` }));
  assert.throws(() => editQuoteRows(value, ['line_0'], { kind: 'copy' }), /20/);
});
