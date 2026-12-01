import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
import { input } from './helpers/platform.mjs';
const quote = await loadDomain();
const { mutateQuoteArray } = await loadDomain('src/app/mutateQuoteArray.ts');

test('跨数组旧结构版本仅刷新后再尝试一次，未知结果和普通失败不得自动重试', async () => {
  for (const code of ['owner_closed', 'busy', 'limit_exceeded']) {
    let attempts = 0;
    const result = await mutateQuoteArray(async () => { attempts++; return { ok: false, code, message: '操作未确认' }; });
    assert.equal(attempts, 1); assert.equal(result.ok, false);
  }
  let attempts = 0;
  const committed = await mutateQuoteArray(async () => ++attempts === 1 ? { ok: false, code: 'stale_structure', message: '旧版本零变更拒绝' } : { ok: true, rowKey: 'one' });
  assert.equal(attempts, 2); assert.equal(committed.rowKey, 'one');
  attempts = 0;
  const rejected = await mutateQuoteArray(async () => { attempts++; return { ok: false, code: 'stale_structure', message: '旧版本零变更拒绝' }; });
  assert.equal(attempts, 2); assert.equal(rejected.ok, false);
});

test('可选服务保留优惠后月费和全期加选金额，不进入合同', () => {
  const value = input();
  value.lines.push({ ...value.lines[0], id: 'optional', kind: 'monthly', quantity: '10', price: '2400', discount: '20', included: false });
  const saved = quote.createSnapshot(value), document = quote.publicDocument(saved);
  assert.equal(document.total, '22600');
  assert.equal(document.optionalLines[0].net, '1920000');
  assert.equal(document.optionalLines[0].fullTermNet, '23040000');
  assert.equal(document.optionalLines[0].discount, '20');
  assert.equal(document.optionalLines[0].description, value.lines[1].description);
});

test('商业核对绑定范围和条款；改价不误报，新增项必须复核，旧快照仍可读', () => {
  const value = { ...input(), commercialReview: { scope: '', terms: '' } };
  assert.throws(() => quote.createSnapshot(value), /复核/);
  value.commercialReview = quote.reviewBasis(value);
  const original = quote.createSnapshot(value);
  value.lines[0].quantity = '3'; value.lines[0].discount = '10';
  assert.doesNotThrow(() => quote.createSnapshot(value));
  value.lines.push({ ...value.lines[0], id: 'two', name: '开发服务' });
  assert.throws(() => quote.createSnapshot(value), /复核/);
  assert.equal(value.delivery, '按约交付');
  assert.deepEqual(quote.readSnapshot(JSON.stringify(original)), original);
  assert.doesNotThrow(() => quote.readSnapshot(JSON.stringify(quote.createSnapshot(input()))));
});

test('固定成果与人天估算使用同一明细金额，成果与验收绑定真实行', () => {
  const value = { ...input(), mode: 'project', projectItems: [{ lineId: 'one', basis: 'fixed', outcome: '需求报告', acceptance: '按确认目录评审' }] };
  assert.throws(() => quote.createSnapshot(value), /固定价/);
  value.lines[0].quantity = '1';
  const document = quote.publicDocument(quote.createSnapshot(value));
  assert.equal(document.lines[0].project.outcome, '需求报告');
  value.projectItems[0].basis = 'effort';
  assert.throws(() => quote.createSnapshot(value), /人天/);
  value.lines[0].unit = '人天'; value.lines[0].quantity = '10';
  assert.equal(quote.createSnapshot(value).totals.base, '100000');
  value.projectItems[0].lineId = 'missing';
  assert.throws(() => quote.createSnapshot(value), /对应/);
});

test('周期起止日使用整月边界，首期一次性、尾期剩余月数、税分配合计精确', () => {
  const value = { ...input(), mode: 'recurring', months: '5', serviceContract: { start: '2026-01-31', billing: 'quarterly', quota: '每月巡检一次', overage: '超额另行书面报价', renewal: '到期前30日协商续约' } };
  value.lines.push({ ...value.lines[0], id: 'monthly', kind: 'monthly', price: '3.33', quantity: '1', unit: '项' });
  const saved = quote.createSnapshot(value), document = quote.publicDocument(saved);
  assert.equal(document.serviceContract.end, '2026-06-29');
  assert.equal(document.billingSchedule.length, 2);
  assert.equal(document.billingSchedule[0].months, 3);
  assert.equal(document.billingSchedule[1].months, 2);
  assert.equal(document.billingSchedule.reduce((sum, period) => sum + BigInt(period.amount), 0n), BigInt(document.total));
  assert.equal(document.billingSchedule[0].once, '20000');
  assert.equal(document.billingSchedule[1].once, '0');
  assert.equal(document.billingSchedule[0].end, '2026-04-29');
  assert.equal(document.billingSchedule[1].start, '2026-04-30');
  const reread = quote.readSnapshot(JSON.stringify(saved));
  assert.deepEqual(quote.publicDocument(reread).billingSchedule, document.billingSchedule);
});

test('错误带行身份、字段与序号，不因第二行错误丢失第一行净额', () => {
  const value = input(); value.lines.push({ ...value.lines[0], id: 'bad', quantity: '0' });
  const issues = quote.quoteIssues(value);
  assert.equal(issues.find(issue => issue.field === 'quantity').lineId, 'bad');
  assert.equal(issues.find(issue => issue.field === 'quantity').index, 1);
  assert.equal(quote.calculateLineAmount(value.lines[0], value.volumeMode).net, '20000');
});

test('付款比例合计错误能定位到付款计划；合法行价仍可核对', () => {
  const value = input(); value.payments[0].percent = '90';
  assert.equal(quote.quoteIssues(value).find(issue => issue.field === 'payments')?.section, 'payments');
  assert.throws(() => quote.createSnapshot(value), /100/);
});

test('新周期报价清空开始日期后不能降级成没有合同的旧报价', async () => {
  const { quoteToValues, valuesToQuote } = await loadDomain('src/app/quoteForm.ts');
  const value = { ...input(), mode: 'recurring', serviceContract: { start: '2026-01-31', billing: 'monthly', quota: '每月巡检', overage: '超额另行报价', renewal: '' } };
  const values = quoteToValues(value); values.serviceStart = null;
  const converted = valuesToQuote(values, new Map(), { mode: 'recurring' }, undefined, true);
  assert.equal(converted.serviceContract.start, '');
  assert.throws(() => quote.createSnapshot(converted), /日期/);
  const old = { ...input(), mode: 'recurring' };
  assert.equal(valuesToQuote(quoteToValues(old), new Map(), { mode: 'recurring' }).serviceContract, undefined);
});
