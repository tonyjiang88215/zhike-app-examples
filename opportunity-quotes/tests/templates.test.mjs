import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDomain } from './helpers/domain.mjs';

const { sceneTemplates, applySceneTemplate } = await loadDomain('src/domain/templates.ts');
const { newQuote } = await loadDomain('src/domain/presets.ts');
const { calculateDraftPricing, createSnapshot, readSnapshot, publicDocument, linePricingExplanation } = await loadDomain();
const item = (id, mode, kind = 'once', price = '100') => ({ mode, currency: 'CNY', free: false, line: { id, name: '企业项目', description: '企业已确认范围', unit: '项', quantity: '1', price, discount: '0', kind, included: true, ...(kind === 'tier' ? { quantity: '10', tier: { minimum: '10', threshold: '50', abovePrice: '90' } } : {}) } });

test('八套模板每种两套，当前目录价冻结，缺项及币种不静默替代', () => {
  assert.equal(sceneTemplates.length, 8);
  for (const mode of ['equipment', 'distribution', 'project', 'recurring']) assert.equal(sceneTemplates.filter(template => template.mode === mode).length, 2);
  for (const template of sceneTemplates) {
    const catalog = { schemaVersion: 1, confirmed: true, items: template.catalogIds.map((id, index) => item(id, template.mode, template.mode === 'distribution' ? 'tier' : template.mode === 'recurring' && !index ? 'monthly' : 'once')) };
    const first = applySceneTemplate(template, catalog);
    assert.equal(first.missing.length, 0);
    const saved = readSnapshot(JSON.stringify(createSnapshot(first.input)));
    assert.equal(saved.input.mode, template.mode);
    assert.equal(saved.input.templateId, template.id);
    assert.equal(saved.input.lines[0].catalogItemId, template.catalogIds[0]);
    catalog.items[0].line.price = '200';
    assert.equal(saved.input.lines[0].price, '100');
    assert.equal(applySceneTemplate(template, catalog).input.lines[0].price, '200');
    catalog.items[0].currency = 'USD';
    const partial = applySceneTemplate(template, catalog);
    assert.equal(partial.missing.length, 1);
    assert.equal(partial.input.lines.some(line => line.catalogItemId === template.catalogIds[0]), false);
  }
});

test('付款错误不破坏有效计价，严格保存仍拒绝且客户件不编造付款金额', () => {
  const input = { ...newQuote('project'), delivery: '约定范围', lines: [item('one', 'project').line], payments: [{ name: '成果确认', percent: '90' }] };
  input.projectItems = [{ lineId: 'one', basis: 'quantity', outcome: '成果报告', acceptance: '客户评审确认' }];
  assert.equal(calculateDraftPricing(input).total, '10600');
  assert.throws(() => createSnapshot(input), /100%/);
  const document = publicDocument({ schemaVersion: 1, pricingVersion: 'quote-pricing.v1', input, totals: calculateDraftPricing(input) });
  assert.equal(document.paymentValid, false);
  assert.deepEqual(document.payments, []);
  input.lines[0].price = '无效';
  assert.throws(() => calculateDraftPricing(input), /单价/);
});

test('周期客户件各行全期金额可相加核对，选配另列但不改变总额', () => {
  const input = { ...newQuote('recurring'), months: '6', delivery: '约定周期', lines: [item('monthly', 'recurring', 'monthly', '3600').line, item('setup', 'recurring', 'once', '3000').line, { ...item('optional', 'recurring').line, included: false }] };
  input.serviceContract.quota = '每月巡检一次';
  const document = publicDocument(createSnapshot(input));
  assert.equal(document.base, '2460000');
  assert.equal(document.lines.reduce((sum, line) => sum + BigInt(line.fullTermNet), 0n), BigInt(document.base));
  assert.equal(document.optionalLines.length, 1);
  assert.equal('internalNote' in document, false);
});

test('分段算式支持小数数量，整单成交档价清晰，历史没有模式不猜测', () => {
  const line = item('tier', 'distribution', 'tier', '850').line;
  line.quantity = '60.5'; line.tier.abovePrice = '760';
  assert.match(linePricingExplanation(line, 'graduated', 'CNY'), /50 项 × CNY 850 \+ 10.5 项 × CNY 760/);
  assert.match(linePricingExplanation(line, 'all', 'CNY'), /60.5 项 × CNY 760/);
  const input = { ...newQuote('equipment'), lines: [item('old', 'equipment').line], delivery: '旧版范围' };
  delete input.mode;
  const old = readSnapshot(JSON.stringify(createSnapshot(input)));
  assert.equal(old.input.mode, undefined);
  assert.equal(publicDocument(old).mode, null);
  assert.throws(() => createSnapshot({ ...input, mode: 'invented' }), /报价模式/);
});


test('管理员模板引用适配企业目录身份；错误分类、失效引用明确缺项', () => {
  const template = sceneTemplates.find(template => template.mode === 'project');
  const catalog = { schemaVersion: 1, confirmed: true, items: [item('own-service', 'project', 'once', '3200'), item('wrong-mode', 'equipment')], templateBindings: [{ templateId: template.id, catalogIds: ['own-service', 'wrong-mode', 'deleted'] }] };
  const applied = applySceneTemplate(template, catalog);
  assert.deepEqual(applied.missing, ['wrong-mode', 'deleted']);
  assert.equal(applied.input.lines.length, 1);
  assert.equal(applied.input.lines[0].catalogItemId, 'own-service');
  assert.equal(applied.input.lines[0].price, '3200');
});
