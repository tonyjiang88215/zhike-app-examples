import test from 'node:test';
import assert from 'node:assert/strict';
import { financeSourceTotals, orderedProjectStages } from '../src/app/pages/project-workbench/project-display.ts';

test('收支小计按币种隔离并保留负数，不合计预算版本和不可读来源', () => {
  const row = (currency, amount) => ({ id: `${currency}-${amount}`, currency, amount });
  const source = { status: 'ready', data: [row('CNY', 100.5), row('USD', 20), row('CNY', -10.25)] };
  assert.deepEqual(financeSourceTotals('receipt', source), [{ currency: 'CNY', amount: 90.25, count: 2 }, { currency: 'USD', amount: 20, count: 1 }]);
  assert.equal(financeSourceTotals('budget', source), null);
  assert.equal(financeSourceTotals('labor', { status: 'unavailable', code: 'permission_denied' }), null);
  assert.deepEqual(financeSourceTotals('labor', { status: 'ready', data: [] }), []);
  assert.equal(financeSourceTotals('receipt', { status: 'ready', data: [row('CNY', Number.MAX_VALUE), row('CNY', Number.MAX_VALUE)] }), null);
});

test('阶段顺序使用原计划、缺日期置后且不修改 ERP 来源或制造依赖顺序', () => {
  const source = [{ id: 'undated', plannedStart: null, plannedFinish: null }, { id: 'last', plannedStart: '2026-10-18', plannedFinish: '2026-10-20' }, { id: 'first', plannedStart: null, plannedFinish: '2026-10-01' }, { id: 'same', plannedStart: '2026-10-18', plannedFinish: '2026-10-19' }];
  const project = { stages: { status: 'ready', data: source } };
  assert.deepEqual(orderedProjectStages(project).map(s => s.id), ['first', 'last', 'same', 'undated']);
  assert.equal(source[0].id, 'undated');
  assert.deepEqual(orderedProjectStages({ stages: { status: 'unavailable', code: 'denied' } }), []);
});
