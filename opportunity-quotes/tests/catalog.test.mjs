import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { sampleCatalog } from './helpers/catalog.mjs';
const { emptyCatalog, validateCatalog, catalogLine } = await loadDomain('src/domain/catalog.ts');

test('目录允许四种标的，选入行独立，零价、非法规则、重复编号和预算明确拒绝', () => {
  const catalog = sampleCatalog();
  assert.deepEqual(new Set(catalog.items.map(item => item.mode)), new Set(['equipment', 'distribution', 'project', 'recurring']));
  assert.equal(validateCatalog(catalog).confirmed, false);
  const tier = catalog.items.find(item => item.mode === 'distribution');
  const selected = catalogLine(tier); selected.tier.abovePrice = '1';
  assert.equal(tier.line.tier.abovePrice, '180'); assert.notEqual(selected.id, tier.line.id);
  const invalid = structuredClone(catalog); invalid.items[0].line.price = '';
  assert.throws(() => validateCatalog(invalid), /单价/);
  invalid.items[0].line.price = '0'; assert.throws(() => validateCatalog(invalid), /免费/);
  invalid.items[0].free = true; assert.equal(validateCatalog(invalid).items[0].line.price, '0');
  invalid.items[0].mode = 'toString'; assert.throws(() => validateCatalog(invalid), /分类/);
  const zeroTier = structuredClone(catalog); zeroTier.items.find(item => item.mode === 'distribution').line.tier.abovePrice = '0';
  assert.throws(() => validateCatalog(zeroTier), /免费/);
  const duplicate = structuredClone(catalog); duplicate.items.push(duplicate.items[0]);
  assert.throws(() => validateCatalog(duplicate), /重复/);
  const tooMany = structuredClone(catalog); tooMany.items = Array.from({ length: 51 }, (_, index) => ({ ...catalog.items[0], line: { ...catalog.items[0].line, id: `item_${index}` } }));
  assert.throws(() => validateCatalog(tooMany), /50/);
  tooMany.items = tooMany.items.slice(0, 50).map(item => ({ ...item, line: { ...item.line, description: '中'.repeat(1000) } }));
  assert.throws(() => validateCatalog(tooMany), /48 KiB/);
});

test('未配置目录为空，不能将空目录确认成企业产品，也不注入虚构标的', () => {
  assert.deepEqual(validateCatalog(emptyCatalog()).items, []);
  assert.throws(() => validateCatalog({ ...emptyCatalog(), confirmed: true }), /1–50/);
});
