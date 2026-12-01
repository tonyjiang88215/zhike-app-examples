import test from 'node:test';
import assert from 'node:assert/strict';
import { erpChips, erpInQueue, erpPriority, erpMoney } from '../src/app/erp-presentation.ts';
const snapshot = { contractStatus: '到期未续约', contractGross: 300000, received: 200000, outstanding: 0, overdueReceivables: 17456600, overdueProjects: 1, activeProjects: 4, snapshotDate: '2026-10-09', contractExpiresAt: '2026-10-31' };
test('原始逾期统计与应收余额矛盾时仍显示核实线索，不计算欠款或确认经营风险', () => {
  assert.equal(erpPriority(snapshot, 'sales'), '核对逾期线索与应收余额');
  assert.equal(erpPriority(snapshot, 'cs'), '核对逾期项目与交付承诺');
  assert.equal(erpInQueue(snapshot, 'coordinate'), true);
  assert.deepEqual(erpChips(snapshot).map(c => c.label), ['合同已到期', '回款待核实']);
});
test('合同金额大于零不推导订阅有效；金额零与金额未知不混同', () => {
  assert.equal(erpChips({ ...snapshot, contractStatus: '', overdueReceivables: 0 })[0].label, '有签约记录');
  assert.equal(erpMoney(0), '¥0.00'); assert.equal(erpMoney(null), '待核实');
  assert.equal(erpInQueue({ ...snapshot, overdueProjects: 0, overdueReceivables: 0, contractExpiresAt: null }, 'week'), false);
});
test('到期窗口使用快照业务日期；原始金额保留小数、不使用科学计数法', () => {
  assert.equal(erpInQueue({ ...snapshot, overdueProjects: 0, overdueReceivables: 0 }, 'week', 30), true);
  assert.equal(erpInQueue({ ...snapshot, overdueProjects: 0, overdueReceivables: 0 }, 'week', 14), false);
  assert.equal(erpMoney(434900.25), '¥434,900.25');
});
