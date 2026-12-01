import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDomain } from './helpers/domain.mjs';

const { createSnapshot, readSnapshot } = await loadDomain();
const { catalogLine } = await loadDomain('src/domain/catalog.ts');
const compare = async (...args) => (await loadDomain('src/domain/comparison.ts')).compareQuotes(...args);
const line = (overrides = {}) => ({ id: 'one', name: '工业控制器', description: '型号 A / IP65', unit: '台', quantity: '1', price: '100', discount: '0', kind: 'once', included: true, ...overrides });
const quote = (overrides = {}) => createSnapshot({ title: '客户报价', currency: 'CNY', validUntil: '2026-11-09', tax: '13', months: '12', volumeMode: 'all', lines: [line()], delivery: '收到预付款后交付。', warranty: '一年质保。', note: '', internalNote: '', payments: [{ name: '签约', percent: '100' }], ...overrides });
const sameScope = { opportunityId: 'opportunity_a', customerId: 'account_a' };
const paired = result => result.rows.filter(row => row.current && row.baseline);

test('目录标的独立选入保留稳定来源，保存重读后仍可匹配', async () => {
  const item = { mode: 'equipment', currency: 'CNY', free: false, line: line({ id: 'catalog_controller_a' }) };
  const current = catalogLine(item);
  const baseline = catalogLine(item);
  assert.notEqual(current.id, baseline.id);
  assert.equal(current.catalogItemId, item.line.id);
  assert.equal(baseline.catalogItemId, item.line.id);
  const saved = readSnapshot(JSON.stringify(quote({ lines: [current] })));
  assert.equal(saved.input.lines[0].catalogItemId, item.line.id);
  const result = await compare(saved, quote({ lines: [baseline] }), sameScope, sameScope);
  assert.equal(result.rows.length, 1);
  assert.equal(paired(result).length, 1);
  assert.equal(result.comparable, true);
});

test('相同目录来源的规格、单位或计价方式变化时不合并', async () => {
  const baseline = quote({ lines: [line({ catalogItemId: 'catalog_controller_a' })] });
  for (const change of [{ description: '型号 B / IP67' }, { unit: '套' }, { kind: 'monthly' }]) {
    const current = quote({ lines: [line({ id: 'other', catalogItemId: 'catalog_controller_a', ...change })] });
    const result = await compare(current, baseline, sameScope, sameScope);
    assert.equal(result.rows.length, 2);
    assert.equal(paired(result).length, 0);
  }
});

test('同一目录标的重复用于多个阶段，不按数组顺序猜测配对', async () => {
  const lines = [line({ id: 'phase_a', catalogItemId: 'catalog_controller_a' }), line({ id: 'phase_b', catalogItemId: 'catalog_controller_a', quantity: '2' })];
  const current = quote({ lines });
  const baseline = quote({ lines: lines.map((item, index) => ({ ...item, id: `old_phase_${index}` })).reverse() });
  const result = await compare(current, baseline, sameScope, sameScope);
  assert.equal(result.rows.length, 4);
  assert.equal(paired(result).length, 0);
});

test('同名不同目录产品保持独立，旧行没有来源时不冒认已有目录来源', async () => {
  const current = quote({ lines: [line({ id: 'new', catalogItemId: 'catalog_controller_a' })] });
  for (const previous of [line({ id: 'old', catalogItemId: 'catalog_controller_b' }), line({ id: 'old' })]) {
    const result = await compare(current, quote({ lines: [previous] }), sameScope, sameScope);
    assert.equal(result.rows.length, 2);
    assert.equal(paired(result).length, 0);
  }
});

test('历史版本无目录来源时，仅唯一且标的语义完全一致的行可匹配', async () => {
  const baseline = quote({ lines: [line({ id: 'old' })] });
  const result = await compare(quote({ lines: [line({ id: 'new', price: '120', quantity: '3' })] }), baseline, sameScope, sameScope);
  assert.equal(result.rows.length, 1);
  assert.equal(paired(result).length, 1);
  assert.equal(result.comparable, true);
  const ambiguous = await compare(quote({ lines: [line({ id: 'first' }), line({ id: 'second' })] }), baseline, sameScope, sameScope);
  assert.equal(ambiguous.rows.length, 3);
  assert.equal(paired(ambiguous).length, 0);
});

test('沿用同一行编号也不能掩盖规格、单位和计价方式的变化', async () => {
  const baseline = quote();
  for (const change of [{ description: '型号 B / IP67' }, { unit: '套' }, { kind: 'monthly' }]) {
    const result = await compare(quote({ lines: [line(change)] }), baseline, sameScope, sameScope);
    assert.equal(result.rows.length, 2);
    assert.equal(paired(result).length, 0);
  }
});

test('未选增项不混入生效标的比较，排除后的一次性报价不被月费误判', async () => {
  const current = quote({ lines: [line(), line({ id: 'optional', kind: 'monthly', included: false })] });
  const result = await compare(current, quote(), sameScope, sameScope);
  assert.equal(result.rows.length, 1);
  assert.equal(paired(result).length, 1);
  assert.equal(result.comparable, true);
});

test('月费周期不一致以及一次性对周期报价不可直接比较总额', async () => {
  const recurring = quote({ months: '12', lines: [line({ kind: 'monthly' })] });
  for (const current of [quote({ months: '6', lines: [line({ kind: 'monthly' })] }), quote()]) {
    const result = await compare(current, recurring, sameScope, sameScope);
    assert.equal(result.comparable, false);
    assert.ok(result.reasons.length > 0);
  }
  const samePeriod = await compare(quote({ months: '12', lines: [line({ kind: 'monthly', price: '120' })] }), recurring, sameScope, sameScope);
  assert.equal(samePeriod.comparable, true);
});

test('不同币种、商机和客户阻止误导性的总额差额', async () => {
  const baseline = quote();
  const cases = [
    [quote({ currency: 'USD' }), sameScope, sameScope],
    [quote(), { ...sameScope, opportunityId: 'opportunity_b' }, sameScope],
    [quote(), { ...sameScope, customerId: 'account_b' }, sameScope],
    [quote(), { opportunityId: '' }, sameScope],
  ];
  for (const [current, currentContext, baselineContext] of cases) {
    const result = await compare(current, baseline, currentContext, baselineContext);
    assert.equal(result.comparable, false);
    assert.ok(result.reasons.length > 0);
  }
  const drafts = await compare(quote(), baseline, { opportunityId: '' }, { opportunityId: '' });
  assert.equal(drafts.comparable, true);
});

test('一次性报价的闲置月数字段不影响总额比较，税率变化可比较含税总额', async () => {
  const result = await compare(quote({ months: '6', tax: '6' }), quote({ months: '12', tax: '13' }), sameScope, sameScope);
  assert.equal(result.comparable, true);
  assert.equal(result.rows.length, 1);
});


test('比较摘要优先交易条件且不修改原差异顺序，最多展示两项', async () => {
  const { comparisonHighlights } = await loadDomain('src/app/quote-comparison-presentation.ts');
  const changes = ['title', 'line.one.description', 'line.one.quantity', 'line.one.price'].map((path, index) => ({ id: String(index), path, label: path, before: '旧值', after: '新值' }));
  const before = structuredClone(changes);
  assert.deepEqual(comparisonHighlights(changes).map(row => row.path), ['line.one.quantity', 'line.one.price']);
  assert.deepEqual(changes, before);
  assert.deepEqual(comparisonHighlights([]), []);
  assert.equal(comparisonHighlights(changes.slice(0, 1)).length, 1);
});


test('比较版本标签保留业务名称，准确保存时间与技术版本标识分离', async () => {
  const { comparisonVersion } = await loadDomain('src/app/quote-comparison-presentation.ts');
  const reference = { id: 'record123456', savedAt: '2026-10-20T03:05:00Z', label: '方案 · 华东 · 2026-10-20 11:05 · 版本123456' };
  assert.deepEqual(comparisonVersion(reference), { name: '方案 · 华东', savedAt: '2026-10-20 11:05' });
  assert.equal(comparisonVersion({ ...reference, label: '外部标注名称' }).name, '外部标注名称');
  assert.deepEqual(comparisonVersion({ ...reference, savedAt: undefined, label: '原始名称' }), { name: '原始名称', savedAt: '' });
});
