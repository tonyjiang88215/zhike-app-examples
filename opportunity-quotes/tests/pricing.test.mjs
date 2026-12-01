import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDomain } from './helpers/domain.mjs';

const { calculateQuote, createSnapshot, readSnapshot, publicDocument, formatMoney, budgets } = await loadDomain();

const line = (overrides = {}) => ({ id: 'one', name: '产品', description: '', unit: '件', quantity: '1', price: '100', discount: '0', kind: 'once', included: true, ...overrides });
const quote = (overrides = {}) => ({ title: '测试报价', currency: 'CNY', validUntil: '2026-11-09', tax: '13', months: '12', volumeMode: 'all', lines: [line()], delivery: '收到预付款后交付。', warranty: '一年质保。', note: '', internalNote: '内部价格测算', payments: [{ name: '签约', percent: '30' }, { name: '交付', percent: '60' }, { name: '验收', percent: '10' }], ...overrides });

test('对话分区是有界可选快照元数据，不进入客户件或报价输入', () => {
  const snapshot = { ...createSnapshot(quote()), conversationScenario: 'quote:6c2576d8-bf11-4ea7-bbcc-24ab3d128d69' };
  assert.equal(readSnapshot(JSON.stringify(snapshot)).conversationScenario, snapshot.conversationScenario);
  assert.equal(readSnapshot(JSON.stringify({ ...snapshot, conversationScenario: `quote:${'a'.repeat(58)}` })).conversationScenario.length, 64);
  assert.throws(() => readSnapshot(JSON.stringify({ ...snapshot, conversationScenario: `quote:${'a'.repeat(59)}` })), /对话分区/);
  assert.equal(JSON.stringify(publicDocument(snapshot)).includes('conversationScenario'), false);
  assert.throws(() => createSnapshot(quote({ conversationScenario: snapshot.conversationScenario })), /不支持/);
  assert.throws(() => readSnapshot(JSON.stringify({ ...snapshot, conversationScenario: 'quote:../bad' })), /对话分区/);
});

test('设备报价、可选增项及升级周期服务使用固定小数金额', () => {
  const standard = quote({ lines: [line({ quantity: '2', price: '80000' }), line({ id: 'parts', quantity: '2', price: '5000', discount: '10' }), line({ id: 'install', price: '20000' }), line({ id: 'freight', price: '4000' }), line({ id: 'warranty', price: '6000', included: false })] });
  assert.equal(calculateQuote(standard).total, '21809000');
  const optional = structuredClone(standard); optional.lines[4].included = true;
  assert.equal(calculateQuote(optional).total, '22487000');
  const pro = structuredClone(standard); pro.lines[0].price = '95000'; pro.lines[1].price = '6500'; pro.lines.push(line({ id: 'cloud', kind: 'monthly', price: '1200' }));
  assert.equal(calculateQuote(pro).total, '27131300');
});

test('分销整单档价与分段累进来自快照，未达起订量拒绝', () => {
  const distribution = quote({ lines: [line({ kind: 'tier', quantity: '120', price: '200', tier: { minimum: '50', threshold: '100', abovePrice: '180' } })] });
  assert.equal(calculateQuote(distribution).total, '2440800');
  assert.equal(calculateQuote({ ...distribution, volumeMode: 'graduated' }).total, '2666800');
  distribution.lines[0].quantity = '100';
  assert.equal(calculateQuote(distribution).total, '2260000');
  distribution.lines[0].quantity = '101';
  assert.equal(calculateQuote(distribution).total, '2054340');
  assert.equal(calculateQuote({ ...distribution, volumeMode: 'graduated' }).total, '2280340');
  distribution.lines[0].quantity = '49';
  assert.throws(() => calculateQuote(distribution), /起订量/);
});

test('项目与周期报价分开一次性费用、月费和合同总额', () => {
  const project = quote({ tax: '6', lines: [line({ quantity: '10', price: '2000' }), line({ id: 'implementation', quantity: '20', price: '1500' }), line({ id: 'license', price: '50000' })] });
  assert.equal(calculateQuote(project).total, '10600000');
  const recurring = quote({ tax: '6', lines: [line({ kind: 'monthly', quantity: '40', price: '150' }), line({ id: 'setup', price: '12000' })] });
  assert.deepEqual(calculateQuote(recurring), { once: '1200000', monthly: '600000', discount: '0', base: '8400000', tax: '504000', total: '8904000', lines: [{ id: 'one', raw: '600000', net: '600000', discount: '0' }, { id: 'setup', raw: '1200000', net: '1200000', discount: '0' }], payments: ['2671200', '5342400', '890400'] });
});

test('一分钱的多段付款不会出现负尾款，分配和严格等于总额', () => {
  const result = calculateQuote(quote({ tax: '0', lines: [line({ price: '0.01' })], payments: [{ name: '一', percent: '50' }, { name: '二', percent: '50' }, { name: '三', percent: '0' }] }));
  assert.deepEqual(result.payments, ['1', '0', '0']);
  assert.equal(result.payments.reduce((sum, value) => sum + BigInt(value), 0n), BigInt(result.total));
});

test('小数精度与超过 Number 安全范围的金额不丢失', () => {
  assert.equal(calculateQuote(quote({ tax: '0', lines: [line({ quantity: '0.1234', price: '1.2345' })] })).total, '15');
  const total = calculateQuote(quote({ tax: '0', lines: [line({ quantity: '99999999.9999', price: '99999999.9999' })] })).total;
  assert.equal(total, '999999999998000000');
  assert.equal(formatMoney(total, 'CNY'), '¥9,999,999,999,980,000.00');
});

test('非法数值、身份字段、自报合计和重复行不能伪装成零或有效报价', () => {
  for (const price of ['-1', '1e3', 'NaN', '0.00001', '', 1]) assert.throws(() => calculateQuote(quote({ lines: [line({ price })] })));
  assert.throws(() => calculateQuote(quote({ tax: '100.0001' })));
  assert.throws(() => calculateQuote(quote({ months: '1.5' })));
  assert.throws(() => calculateQuote(quote({ actorId: 'someone' })));
  assert.throws(() => calculateQuote(quote({ total: '1' })));
  assert.throws(() => calculateQuote(quote({ lines: [line(), line()] })), /重复/);
  assert.throws(() => calculateQuote(quote({ validUntil: '2026-02-30' })), /日期/);
  assert.throws(() => calculateQuote(quote({ payments: [{ name: '签约', percent: '90' }] })), /100%/);
});

test('快照逐字保留长条款、转义和 Unicode，历史读取不重新计算', () => {
  const note = '中文"\\🧭\n'.repeat(900);
  const snapshot = createSnapshot(quote({ note }));
  const serialized = JSON.stringify(snapshot);
  assert.equal(readSnapshot(serialized).input.note, note);
  const historical = JSON.parse(serialized);
  historical.totals = { once: '88', monthly: '0', discount: '12', base: '88', tax: '11', total: '99', lines: [{ id: 'one', raw: '100', net: '88', discount: '12' }], payments: ['30', '59', '10'] };
  assert.equal(readSnapshot(JSON.stringify(historical)).totals.total, '99');
  historical.totals.payments[0] = '31';
  assert.throws(() => readSnapshot(JSON.stringify(historical)), /合计不一致/);
  assert.equal(snapshot.pricingVersion, 'quote-pricing.v1');
  assert.ok(new TextEncoder().encode(serialized).byteLength <= budgets.snapshotBytes);
});

test('客户模型显式白名单排除内部备注与未选增项，不传整个快照', () => {
  const snapshot = createSnapshot(quote({ lines: [line(), line({ id: 'optional', included: false })] }));
  const document = publicDocument(snapshot);
  assert.equal('internalNote' in document, false);
  assert.equal('input' in document, false);
  assert.equal(document.lines.length, 1);
  assert.equal(JSON.stringify(document).includes('内部价格测算'), false);
});

test('行数、阶段数和 UTF-8 字节预算明确拒绝，不卡在字符数误判', () => {
  assert.throws(() => createSnapshot(quote({ lines: Array.from({ length: 21 }, (_, i) => line({ id: String(i) })) })), /20/);
  assert.throws(() => createSnapshot(quote({ payments: Array.from({ length: 6 }, () => ({ name: '付款', percent: '0' })) })), /5/);
  assert.throws(() => createSnapshot(quote({ note: '中'.repeat(12000), warranty: '中'.repeat(8000) })), /48 KiB/);
});

test('草稿容量包含完整抬头，恰好48 KiB允许，增加一字节即拒绝', async () => {
  const { assertDocumentSnapshotBudget, jsonBytes } = await loadDomain();
  const context = { company: { schemaVersion: 1, name: '报价公司', address: '上海', phone: '', email: '' }, companyRevision: 1, customer: { accountId: 'customer_1', name: '客户完整名称', websites: [] }, preparedBy: { name: '销售', email: '' } };
  const input = quote({ note: '\\'.repeat(12000), delivery: '\\'.repeat(11000), warranty: '' });
  const withDocument = snapshot => ({ ...snapshot, document: { number: 'Q-00000000-0000-4000-8000-000000000000', issuedAt: '2000-01-01T00:00:00.000Z', context } });
  input.warranty = 'a'.repeat(budgets.snapshotBytes - jsonBytes(withDocument(createSnapshot(input))));
  assert.equal(jsonBytes(withDocument(createSnapshot(input))), budgets.snapshotBytes);
  assert.doesNotThrow(() => assertDocumentSnapshotBudget(createSnapshot(input), context));
  assert.throws(() => assertDocumentSnapshotBudget({ ...createSnapshot(input), conversationScenario: 'quote:6c2576d8-bf11-4ea7-bbcc-24ab3d128d69' }, context), /48 KiB/);
  input.warranty += 'a';
  assert.ok(jsonBytes(createSnapshot(input)) < budgets.snapshotBytes);
  assert.throws(() => assertDocumentSnapshotBudget(createSnapshot(input), context), /48 KiB/);
});


test('新建有效期基于上海当天加30日，跨月跨年且历史日期保持冻结', async () => {
  const { newQuote } = await loadDomain('src/domain/presets.ts');
  assert.equal(newQuote('equipment', new Date('2026-12-31T16:30:00Z')).validUntil, '2027-01-31');
  assert.equal(newQuote('project', new Date('2028-01-31T08:00:00Z')).validUntil, '2028-03-01');
});

test('草稿交付安排未填写时可计算真实金额，正式快照仍拒绝缺少交付内容', async () => {
  const { createDraftSnapshot } = await loadDomain();
  const input = quote({ delivery: '' });
  assert.equal(createDraftSnapshot(input).totals.total, '11300');
  assert.equal(createDraftSnapshot(input).input.delivery, '');
  assert.throws(() => createSnapshot(input), /交付安排/);
});
