import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from './helpers/domain.mjs';
const { catalogPresentation, readCatalogText, importRowText } = await loadDomain('src/server/catalog-presentation.ts');
const long = '完整规格原文'.repeat(4000) + '尾部不可丢失';
const spec = value => ({ fieldSlug: 'spec_manual', label: '详细规格原文', type: 'text', value });
const item = value => ({ mode: 'equipment', currency: 'CNY', free: false, code: 'A001', line: { id: 'line1', name: '网关', description: value.slice(0, 300) + value.slice(-1), unit: '台', quantity: '1', price: '6500', discount: '0', kind: 'once', included: true }, specifications: [spec(value)] });
test('预览不交付长规格、长说明、原文或来源副本；保留结构、金额和确认摘要且不改变原数据', () => {
  const input = { id: 'flow1', confirmationDigest: 'a'.repeat(64), cursor: 'x'.repeat(400), prices: { rows: [{ rowKey: 'row_2', values: { name: '网关', description: long, unit_price: '6500', specifications_json: JSON.stringify({ version: 1, items: [spec(long), { fieldSlug: 'spec_voltage', label: '电压', type: 'number', unit: 'V', value: 24 }] }) }, sourceRef: { fields: { description: { quote: long } } } }] }, evidence: { originalValue: { value: long }, quote: long } };
  const previous = structuredClone(input), preview = catalogPresentation(input);
  assert.deepEqual(input, previous);
  assert.ok(JSON.stringify(preview).length < 2200);
  assert.equal(preview.confirmationDigest, input.confirmationDigest);
  assert.equal(preview.cursor, input.cursor);
  assert.equal(preview.prices.rows[0].values.unit_price, '6500');
  assert.deepEqual(preview.prices.rows[0].sourceRef, {});
  const specs = JSON.parse(preview.prices.rows[0].values.specifications_json).items;
  assert.equal(specs[1].value, 24);
  assert.equal(specs[0].value.length, 161);
  assert.equal(preview.evidence.originalValue.value.length, 161);
  assert.equal(JSON.stringify(preview).includes('尾部不可丢失'), false);
});
test('相同前缀、相同长度但尾部不同的长值仍报告真实变化', () => {
  const before = item(long + '甲'), after = item(long + '乙');
  const preview = catalogPresentation({ planned: [{ item: after }], before: { line1: before } });
  assert.equal(preview.before.line1.line.description, preview.planned[0].item.line.description);
  assert.ok(preview.displayChangedFields.line1.includes('description'));
  assert.ok(preview.displayChangedFields.line1.includes('spec_manual'));
});
test('点击全文按当前记录及版本重读；来源/全文预览不成为正式值', async () => {
  const calls = [], store = { async get(recordId, revision) { calls.push([recordId, revision]); if (revision !== 2) throw new Error('revision_conflict'); return { item: item(long) }; } };
  assert.equal((await readCatalogText(store, {}, { recordId: 'price1', expectedRevision: 2, fieldSlug: 'spec_manual' })).value, long);
  assert.deepEqual(calls, [['price1', 2]]);
  await assert.rejects(() => readCatalogText(store, {}, { recordId: 'price1', expectedRevision: 1, fieldSlug: 'description' }), /revision_conflict/);
  await assert.rejects(() => readCatalogText(store, {}, { recordId: 'price1', fieldSlug: 'description' }), /重新读取/);
  await assert.rejects(() => readCatalogText(store, {}, { recordId: 'price1', importId: 'snap1', fieldSlug: 'description' }), /引用/);
  await assert.rejects(() => readCatalogText(store, {}, { recordId: 'price1', expectedRevision: 2, fieldSlug: 'credentials' }), /字段/);
});
test('核对前后全文来自同成员冻结计划，失效行与缺失历史拒绝，不回退到其他条目', async () => {
  const store = { async review(id) { assert.equal(id, 'snap1'); return { planned: [{ item: item(long) }], before: { line1: item(long + '旧') } }; } };
  assert.equal((await readCatalogText(store, {}, { importId: 'snap1', rowKey: 'line1', fieldSlug: 'spec_manual' })).value, long);
  assert.equal((await readCatalogText(store, {}, { importId: 'snap1', rowKey: 'line1', fieldSlug: 'spec_manual', side: 'before' })).value, long + '旧');
  await assert.rejects(() => readCatalogText(store, {}, { importId: 'snap1', rowKey: 'wrong', fieldSlug: 'description' }), /不存在/);
});
test('整表全文仅返回选定行与规格，错误行及错误引用拒绝', async () => {
  const review = { rows: [{ rowKey: 'row_2', values: { specifications_json: JSON.stringify({ version: 1, items: [spec(long)] }) } }] };
  const bulk = { async fieldText(id, rowKey, field) { assert.equal(id, 'flow1'); return importRowText(review, rowKey, field); } };
  assert.equal((await readCatalogText({}, bulk, { bulkId: 'flow1', rowKey: 'row_2', fieldSlug: 'spec_manual' })).value, long);
  await assert.rejects(() => readCatalogText({}, bulk, { bulkId: 'flow1', rowKey: 'row_3', fieldSlug: 'spec_manual' }), /失效/);
  await assert.rejects(() => readCatalogText({}, bulk, { bulkId: 'flow1', rowKey: 'row_2', fieldSlug: 'spec_unknown' }), /没有文字/);
});
