import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
import { sampleCatalog, presetQuote } from './helpers/catalog.mjs';
const assistant = await loadDomain('src/domain/assistant.ts');

test('替代候选同源独立核价，禁止混入单份字段、嵌套身份和部分非法候选', async () => {
  const { validateProposal, proposalChoices } = await loadDomain('src/domain/quote-proposals.ts');
  const basis = { scenario: 'quote:multi', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, input = presetQuote('project');
  const alternatives = ['2', '4'].map((quantity, index) => ({ name: `范围${index + 1}`, reason: '客户明确的两种工作量', patch: { changes: [{ action: 'update', lineId: input.lines[0].id, quantity }] } }));
  const proposal = validateProposal({ basis, alternatives }), choices = proposalChoices(proposal);
  assert.equal(choices.length, 2); assert.deepEqual(choices[0].patch.basis, basis);
  assert.equal(assistant.applySuggestion(input, choices[0].patch).lines[0].quantity, '2');
  assert.equal(assistant.applySuggestion(input, choices[1].patch).lines[0].quantity, '4');
  assert.throws(() => validateProposal({ basis, alternatives, note: '不能混合单份路径' }));
  assert.throws(() => validateProposal({ basis, alternatives: [alternatives[0]] }));
  assert.throws(() => validateProposal({ basis, alternatives: [...alternatives, { name: '坏候选', reason: '无', patch: { tax: '101' } }] }));
  assert.throws(() => validateProposal({ basis, alternatives: [{ ...alternatives[0], patch: { ...alternatives[0].patch, basis } }, alternatives[1]] }));
});

test('选择采用只派生明确字段，数量与额外说明可分开，原候选及版本依据保持', () => {
  const input = presetQuote('project'), basis = { scenario: 'quote:select', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  const patch = { basis, note: '额外说明', changes: [{ action: 'update', lineId: input.lines[0].id, quantity: '4' }] }, before = structuredClone(patch);
  assert.deepEqual(assistant.suggestionGroups(patch), ['note', 'pricing']);
  assert.equal(assistant.selectSuggestion(patch, []), null);
  const selected = assistant.selectSuggestion(patch, ['pricing']);
  assert.deepEqual(selected, { basis, changes: patch.changes });
  const next = assistant.applySuggestion(input, selected);
  assert.equal(next.note, input.note); assert.equal(next.lines[0].quantity, '4'); assert.deepEqual(next.lines.slice(1), input.lines.slice(1));
  assert.deepEqual(patch, before);
  assert.throws(() => assistant.selectSuggestion(patch, ['title']));
  assert.throws(() => assistant.selectSuggestion({ ...patch, injected: '不能借选择丢弃非法字段' }, ['pricing']));
});

test('明细拆分、临时增项和周期条件只能整组派生，原候选仍必须完整合法', () => {
  const input = { ...presetQuote('recurring'), mode: 'recurring', serviceContract: { start: '2026-11-01', billing: 'monthly', quota: '原额度', overage: '原超额', renewal: '原续约' } }, catalog = { ...sampleCatalog(), confirmed: true };
  const addition = catalog.items.find(item => item.line.kind === 'monthly');
  const patch = { basis: { scenario: 'quote:select', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, months: '24', serviceContract: { billing: 'quarterly' }, changes: [{ action: 'update', lineId: input.lines[0].id, quantity: '1' }, { action: 'add', catalogItemId: addition.line.id, quantity: '2' }], lines: [{ name: '安装', description: '一次性', unit: '次', quantity: '1', price: '500' }], note: '额外说明' };
  assert.deepEqual(assistant.suggestionGroups(patch), ['note', 'pricing']);
  const selected = assistant.selectSuggestion(patch, ['pricing']);
  for (const key of ['changes', 'lines', 'months', 'serviceContract']) assert.deepEqual(selected[key], patch[key]);
  const next = assistant.applySuggestion(input, selected, (() => { let n = 0; return () => `new-${++n}`; })(), catalog);
  assert.equal(next.months, '24'); assert.equal(next.serviceContract.billing, 'quarterly'); assert.equal(next.note, input.note);
  assert.equal(next.lines.length, input.lines.length + 2); assert.equal(next.lines.at(-2).catalogItemId, addition.line.id);
  assert.throws(() => assistant.selectSuggestion(patch, ['changes']));
  assert.throws(() => assistant.selectSuggestion({ ...patch, months: '61' }, ['note']));
});

test('报价版本与属性顺序无关，人工半输入和内部改动也使版本变化', async () => {
  const input = presetQuote('project');
  assert.equal(await assistant.quoteDraftVersion(input), await assistant.quoteDraftVersion(Object.fromEntries(Object.entries(input).reverse())));
  assert.notEqual(await assistant.quoteDraftVersion(input), await assistant.quoteDraftVersion({ ...input, internalNote: '人工修改' }));
  assert.notEqual(await assistant.quoteDraftVersion(input), await assistant.quoteDraftVersion({ ...input, tax: '6.' }));
});

test('目录新增周期行和已有行拆分保留稳定来源、项目成果与精确核价', () => {
  const catalog = { ...sampleCatalog(), confirmed: true }, input = { ...presetQuote('project'), mode: 'project', projectItems: [] };
  input.projectItems = input.lines.map(line => ({ lineId: line.id, basis: 'quantity', outcome: '', acceptance: '' }));
  const line = input.lines[0], addition = catalog.items.find(item => item.currency === input.currency && item.line.kind === 'once');
  const patch = { basis: { scenario: 'quote:test', draftVersion: 'a'.repeat(64), catalogRevision: 1 }, changes: [{ action: 'update', lineId: line.id, quantity: '1.75' }, { action: 'add', catalogItemId: addition.line.id, quantity: '0.25' }] };
  const next = assistant.applySuggestion(input, patch, () => 'split-added', catalog);
  assert.equal(next.lines[0].quantity, '1.75'); assert.equal(next.lines[0].id, line.id);
  assert.equal(next.lines.at(-1).catalogItemId, addition.line.id);
  assert.equal(next.lines.at(-1).price, addition.line.price);
  assert.equal(next.projectItems.at(-1).lineId, 'split-added');
  const monthly = catalog.items.find(item => item.line.kind === 'monthly');
  const recurring = { ...presetQuote('recurring'), mode: 'recurring' };
  assert.equal(assistant.applySuggestion(recurring, { basis: patch.basis, changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] }, () => 'monthly-added', catalog).lines.at(-1).kind, 'monthly');
  assert.throws(() => assistant.applySuggestion(input, { ...patch, changes: [{ action: 'update', lineId: 'foreign', quantity: '2' }] }, () => 'new', catalog));
  assert.throws(() => assistant.applySuggestion(input, { ...patch, changes: [{ action: 'add', catalogItemId: 'invented', quantity: '1' }] }, () => 'new', catalog));
  assert.throws(() => assistant.applySuggestion(input, { ...patch, changes: patch.changes }, () => 'new', { ...catalog, confirmed: false }));
  assert.equal(input.lines[0].quantity, line.quantity);
});

test('需求与检查不能无版本依据、空检查或伪造目录身份', () => {
  const basis = { scenario: 'quote:test', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  assert.throws(() => assistant.validateSuggestion({ facts: [{ text: '双向同步', source: '客户要求双向同步' }] }));
  assert.throws(() => assistant.validateSuggestion({ basis, checks: [] }));
  assert.throws(() => assistant.validateSuggestion({ basis, changes: [{ action: 'update', lineId: 'line', catalogItemId: 'forged' }] }));
  const patch = assistant.validateSuggestion({ basis, facts: [{ text: '双向同步', source: '客户要求双向同步' }], questions: ['接口文档是否已提供？'], checks: [{ label: '接口边界', status: 'pending', detail: '缺少文档', source: '待客户提供' }] });
  assert.equal(patch.checks[0].status, 'pending');
});

test('周期合同只修改明确字段，月数与开始日期沿用原内核校验', () => {
  const input = { ...presetQuote('recurring'), mode: 'recurring', serviceContract: { start: '2026-11-01', billing: 'monthly', quota: '原额度', overage: '原超额条款', renewal: '原续约条款' } };
  const basis = { scenario: 'quote:test', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  const next = assistant.applySuggestion(input, { basis, months: '24', serviceContract: { billing: 'quarterly' } });
  assert.equal(next.months, '24'); assert.equal(next.serviceContract.billing, 'quarterly');
  assert.equal(next.serviceContract.quota, '原额度'); assert.equal(next.serviceContract.start, '2026-11-01');
  assert.throws(() => assistant.applySuggestion(input, { basis, months: '61' }));
  assert.throws(() => assistant.applySuggestion(input, { basis, serviceContract: { start: '2026-02-31' } }));
  assert.throws(() => assistant.applySuggestion(input, { basis, serviceContract: { billing: 'weekly' } }));
});

test('目录新增的本单范围覆盖标准说明，但保留目录来源计价且兼容省略', () => {
  const input = presetQuote('project'), catalog = { ...sampleCatalog(), confirmed: true }, item = catalog.items.find(item => item.mode === 'project');
  item.line.description = '验收检查、用户培训和上线支持，每人天8小时';
  const original = structuredClone(catalog), basis = { scenario: 'quote:scoped-add', draftVersion: 'a'.repeat(64), catalogRevision: 1 };
  const description = '1名顾问远程半天，仅验收清单核对与上线切换答疑；不含培训及新功能开发。';
  const change = { action: 'add', catalogItemId: item.line.id, quantity: '0.5', description };
  const result = assistant.applySuggestion(input, { basis, changes: [change] }, () => 'scoped-new', catalog), line = result.lines.at(-1);
  assert.equal(line.description, description); assert.equal(line.catalogItemId, item.line.id); assert.equal(line.price, item.line.price); assert.equal(line.unit, item.line.unit); assert.equal(line.kind, item.line.kind); assert.equal(line.quantity, '0.5');
  assert.deepEqual(catalog, original); assert.deepEqual(result.lines.slice(0, -1), input.lines);
  const legacy = assistant.applySuggestion(input, { basis, changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '0.5' }] }, () => 'legacy-new', catalog);
  assert.equal(legacy.lines.at(-1).description, item.line.description);
  for (const extra of [{ description: '长'.repeat(1001) }, { price: '1' }, { unit: '月' }, { name: '假型号' }]) assert.throws(() => assistant.applySuggestion(input, { basis, changes: [{ ...change, ...extra }] }, () => 'bad', catalog));
});
