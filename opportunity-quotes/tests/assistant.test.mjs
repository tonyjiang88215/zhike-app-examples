import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { presetQuote, sampleCatalog } from './helpers/catalog.mjs';
const assistant = await loadDomain('src/domain/assistant.ts');
const { newQuote } = await loadDomain('src/domain/presets.ts');
const { calculateDraftPricing } = await loadDomain();
test('填写建议保留原字段、目录来源及内部备注，并沿用整数计价', () => {
  const input = newQuote('project'); input.internalNote = '内部原文';
  input.lines = [{ id:'existing',catalogItemId:'catalog-a',name:'已有项目',description:'',unit:'项',quantity:'1',price:'100',discount:'0',kind:'once',included:true }];
  input.projectItems = [{ lineId: 'existing', basis: 'fixed', outcome: '用户确认的成果', acceptance: '用户确认的验收' }];
  let n = 0;
  const next = assistant.applySuggestion(input, { tax:'6', lines:[{name:'实施',description:'',unit:'天',quantity:'3',price:'2000'},{name:'培训',description:'',unit:'天',quantity:'2',price:'1500'}] }, () => `new-${++n}`);
  assert.equal(next.internalNote, input.internalNote); assert.equal(next.delivery, input.delivery);
  assert.deepEqual(next.lines[0], input.lines[0]); assert.equal(input.lines.length, 1);
  assert.equal(calculateDraftPricing(next).total, '964600');
  assert.deepEqual(next.projectItems[0], input.projectItems[0]);
  assert.deepEqual(next.projectItems.slice(1), next.lines.slice(1).map(line => ({ lineId: line.id, basis: 'quantity', outcome: '', acceptance: '' })));
  assert.throws(() => assistant.applySuggestion(input, { lines: [{ name: '重复身份', description: '', unit: '项', quantity: '1', price: '1' }] }, () => 'existing'));
});
test('拒绝客户和目录身份伪造、畸形金额、超量与空名称', () => {
  const input = newQuote('project');
  for (const patch of [{customerId:'foreign'},{tax:'101'},{title:''},{lines:[{name:'实施',description:'',unit:'天',quantity:'1',price:'1e10'}]}, {lines:[{name:'实施',description:'',unit:'天',quantity:'1',price:'100',catalogItemId:'forged'}]}]) assert.throws(() => assistant.applySuggestion(input, patch));
  const line = {name:'实施',description:'',unit:'天',quantity:'1',price:'100'};
  assert.throws(() => assistant.applySuggestion(input,{lines:Array(21).fill(line)}));
});

test('建议中的多层换行在校验和应用时变成LF，其他转义及原输入保持', () => {
  const raw = { delivery: '第一阶段\r\n第二阶段', note: String.raw`3次答疑已含\n差旅另报销`, deliverables: String.raw`1. 明示成果甲\\n2. 明示成果乙`, acceptance: String.raw`第一项\r\n第二项`, exclusions: String.raw`1. 明示范围外甲\\r\\n2. 明示范围外乙`, lines: [{ name: '培训', description: String.raw`8人参加\n按场计费，保留\t和\u4e00`, unit: '场', quantity: '1', price: '1500' }] };
  const original = structuredClone(raw), checked = assistant.validateSuggestion(raw);
  assert.equal(checked.delivery, '第一阶段\n第二阶段'); assert.equal(checked.note, '3次答疑已含\n差旅另报销');
  assert.equal(checked.deliverables, '1. 明示成果甲\n2. 明示成果乙'); assert.equal(checked.acceptance, '第一项\n第二项'); assert.equal(checked.exclusions, '1. 明示范围外甲\n2. 明示范围外乙');
  assert.equal(checked.lines[0].description, '8人参加\n按场计费，保留\\t和\\u4e00'); assert.equal(checked.lines[0].unit, '场');
  assert.deepEqual(raw, original); assert.deepEqual(assistant.validateSuggestion(checked), checked);
  const next = assistant.applySuggestion(newQuote('project'), raw, () => 'new');
  assert.equal(next.note, checked.note); assert.equal(next.lines[0].description, checked.lines[0].description);
  assert.throws(() => assistant.validateSuggestion({ note: String.raw`\n`.repeat(1501) }), /格式不正确/);
  assert.throws(() => assistant.validateSuggestion({ tax: String.raw`6\n` }), /税率/);
});

test('未提供的交付成果、验收和排除条款不会由建议校验或应用自动生成', () => {
  const input = newQuote('project'); input.deliverables = '用户手填成果'; input.acceptance = '用户手填验收'; input.exclusions = '用户手填范围外';
  const patch = { note: '3次答疑已含，差旅本次未计入', lines: [{ name: '培训', description: '8人参加，按场计费', unit: '场', quantity: '1', price: '1500' }] };
  assert.deepEqual(Object.keys(assistant.validateSuggestion(patch)).sort(), ['lines', 'note']);
  const next = assistant.applySuggestion(input, patch, () => 'new');
  for (const key of ['deliverables', 'acceptance', 'exclusions']) assert.equal(next[key], input[key]);
  assert.equal(next.lines[0].quantity, '1'); assert.equal(calculateDraftPricing(next).total, '159000');
});


const { buildQuoteAssistantContext } = await loadDomain('src/app/quoteAssistantContext.ts');
const readData = context => JSON.parse(context.slice(context.indexOf('\n{') + 1));

for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} AI背景保留当前报价、全部目录和精确金额，不扩散内部字段`, () => {
  const input = { ...presetQuote(mode), mode }, catalog = sampleCatalog();
  input.internalNote = 'PRIVATE-报价底线-禁止传入';
  const data = readData(buildQuoteAssistantContext({ input, catalog, customer: '当前客户', opportunity: '当前商机' }));
  assert.equal(data.quote.mode, mode);
  assert.equal(data.quote.lines[0].price, input.lines[0].price);
  assert.equal(data.catalog.items.length, catalog.items.length);
  assert.equal(data.customer, '当前客户');
  assert.ok(data.calculation.totals.total);
  assert.equal(data.calculation.unit, '币种主单位（元）');
  assert.equal(JSON.stringify(data).includes('PRIVATE-'), false);
  assert.equal('commercialReview' in data.quote, false);
});

test('空报价、非法半输入和极小金额不冒充有效金额或损失字符串精度', () => {
  const input = presetQuote('equipment'), catalog = sampleCatalog();
  input.lines = [input.lines[0]];
  input.lines[0].quantity = '3.';
  let data = readData(buildQuoteAssistantContext({ input, catalog }));
  assert.equal(data.quote.lines[0].quantity, '3.');
  assert.equal(data.calculation.totals, null);
  assert.ok(data.calculation.issues.length);
  input.lines[0].quantity = '0.0001'; input.lines[0].price = '99999999.9999';
  data = readData(buildQuoteAssistantContext({ input, catalog }));
  assert.equal(data.quote.lines[0].price, '99999999.9999');
  assert.equal(data.calculation.totals.base, '¥10,000.00');
  input.lines = [];
  assert.equal(readData(buildQuoteAssistantContext({ input, catalog })).calculation.totals, null);
});

test('超过32KiB拒绝整份资料，不静默截断中文条款或目录', () => {
  const input = presetQuote('project');
  input.delivery = '长'.repeat(12000);
  assert.throws(() => buildQuoteAssistantContext({ input, catalog: sampleCatalog() }), /32 KiB/);
});

test('AI金额只提供带币种的元，不把1462800分暴露为可误读的总额', () => {
  const input = presetQuote('equipment'), template = input.lines[0];
  input.tax = '6';
  input.lines = ['3200', '2400', '2800', '2200', '3200'].map((price, index) => ({ ...template, id: `amount_${index}`, quantity: '1', price, discount: '0', kind: 'once' }));
  const context = buildQuoteAssistantContext({ input, catalog: sampleCatalog() });
  const data = readData(context);
  assert.equal(data.calculation.totals.total, '¥14,628.00');
  assert.equal(data.calculation.totals.base, '¥13,800.00');
  assert.equal(data.calculation.totals.tax, '¥828.00');
  assert.ok(context.includes('CNY ¥14,628.00'));
  assert.equal(context.includes('1462800'), false);
});


test('消息内审阅只接受少量既有行调整，复杂周期与长内容进入完整审阅', async () => {
  const { canReviewInline } = await loadDomain('src/app/quoteInlineReview.ts');
  const input = presetQuote('project'), line = input.lines[0];
  const change = { action: 'update', lineId: line.id, quantity: '4' };
  assert.equal(canReviewInline({ changes: [change], note: '边界待确认' }, input), true);
  for (const patch of [{}, { title: 'a', tax: '6', note: 'b' }, { changes: [{ ...change, action: 'remove' }] }, { changes: [change, change] }, { months: '12' }, { serviceContract: { quota: '4' } }, { lines: [] }, { changes: [{ ...change, quantity: '1', price: '2', discount: '3', included: false }] }, { changes: [change], questions: ['长'.repeat(500)] }, { note: '长'.repeat(501) }]) assert.equal(canReviewInline(patch, input), false);
  assert.equal(canReviewInline({ changes: [change] }, { ...input, lines: input.lines.map(row => ({ ...row, kind: 'monthly' })) }), false);
  const description = { ...change, description: '新规格' };
  assert.equal(canReviewInline({ changes: [description] }, { ...input, lines: input.lines.map(row => ({ ...row, description: '长'.repeat(501) })) }), false);
});

test('导入目录编码与内部ID不同：准备态与工作态均提供可直接复制的catalogItemId', async () => {
  const { buildPreparationContext } = await loadDomain('src/app/quoteAssistantContext.ts');
  const catalog = sampleCatalog();
  catalog.confirmed = true;
  catalog.items = catalog.items.slice(0, 1);
  catalog.items[0].code = 'DEMO-SV-API';
  catalog.items[0].line.id = 'row_fc8b50be6ae20a68052f2a83a544c586';
  for (const context of [buildPreparationContext('quote:conference', catalog), buildQuoteAssistantContext({ input: newQuote('project'), catalog })]) {
    const item = readData(context).catalog.items[0];
    assert.equal(item.catalogItemId, catalog.items[0].line.id);
    assert.notEqual(item.catalogItemId, item.code);
    assert.throws(() => assistant.applySuggestion(newQuote('project'), { basis: { scenario: 'quote:conference', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, changes: [{ action: 'add', catalogItemId: item.code, quantity: '2' }] }, () => 'invalid', catalog), /条目不存在/);
    const next = assistant.applySuggestion(newQuote('project'), { basis: { scenario: 'quote:conference', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, changes: [{ action: 'add', catalogItemId: item.catalogItemId, quantity: '2' }] }, () => 'new', catalog);
    assert.equal(next.lines[0].catalogItemId, catalog.items[0].line.id);
    assert.equal(next.lines[0].price, catalog.items[0].line.price);
  }
});

test('月费目录明确数量与时长的独立维度，三个月运维只乘一次时长', async () => {
  const { buildPreparationContext } = await loadDomain('src/app/quoteAssistantContext.ts');
  const item = sampleCatalog().items[0];
  Object.assign(item, { mode: 'project', code: 'DEMO-SV-SUPPORT' });
  Object.assign(item.line, { id: 'support', name: '系统运维支持', kind: 'monthly', unit: '月', price: '1800', quantity: '1' });
  const catalog = { schemaVersion: 1, confirmed: true, items: [item] };
  const data = readData(buildPreparationContext('quote:conference', catalog));
  assert.equal(data.catalog.items[0].pricing.durationField, 'months');
  assert.equal(data.catalog.items[0].pricing.quantityRole, 'concurrent_units');
  const input = newQuote('project');
  input.lines = [{ id: 'api', name: '接口', description: '', unit: '个', price: '8000', quantity: '1', discount: '0', included: true, kind: 'once' }, { id: 'impl', name: '实施', description: '', unit: '人天', price: '1600', quantity: '2', discount: '0', included: true, kind: 'once' }, { id: 'train', name: '培训', description: '', unit: '场', price: '3000', quantity: '1', discount: '0', included: true, kind: 'once' }];
  input.projectItems = input.lines.map(line => ({ lineId: line.id, basis: 'quantity', outcome: '', acceptance: '' }));
  const next = assistant.applySuggestion(input, { tax: '0', months: '3', basis: { scenario: 'quote:conference', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, changes: [{ action: 'add', catalogItemId: data.catalog.items[0].catalogItemId, quantity: '1' }] }, () => 'support-line', catalog);
  assert.equal(calculateDraftPricing(next).base, '1960000');
});
