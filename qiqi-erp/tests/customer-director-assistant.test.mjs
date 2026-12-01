import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['src/app/pages/customer-operations/assistant-context.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { buildOperatingDiscussion } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const customer = id => ({ id, name: '客户' + id, opportunities: [{ id: 'o-' + id, name: '合作' + id, lifecycle: 'open', stage: '需求确认', amount: 100.01, closeDate: null, description: '实际需求' + id, businessContext: { requirement: '需求' + id, nextAction: '讨论范围', nextDate: '2026-10-21' }, aiClues: { conditions: '预算待核实', success: '候选结果' } }], opportunityStatus: 'ready', truth: { status: 'partial', currentState: { text: '经营情况' + id, evidenceRefs: ['ev-' + id] }, facts: [], ongoingStates: [], hasMoreFacts: true, asOf: '2026-10-15' } });
const input = () => ({ kind: 'portfolio', customers: [customer('a'), customer('b')], role: 'sales', entries: [], erp: new Map([['a', { accountId: 'a', snapshotDate: '2026-10-13', currencyCode: 'CNY', contractGross: 1000.01, received: 500, outstanding: 500.01, overdueReceivables: null, projectCount: 1 }]]), projects: new Map(), historyComplete: false, readAt: '2026-10-15' });
const payload = result => JSON.parse(result.context.match(/```json\n([\s\S]*)\n```/)[1]);
test('组合摘要包含全部目录，来源精度与部分覆盖保留，未读项目不当空集合', async () => {
  const i = input(); i.customers.push(...Array.from({ length: 7 }, (_, n) => customer('extra' + n)));
  const r = await buildOperatingDiscussion(i), p = payload(r);
  assert.equal(p.customers.length, 9); assert.equal(p.customers.at(-1).id, 'extra6');
  assert.equal(p.customers[0].customerFunds.outstanding, 500.01);
  assert.equal(p.customers[0].customerFunds.overdueReceivables, null);
  assert.equal(p.customers[0].projects.status, 'unread');
  assert.equal(p.coverage.managementHistoryComplete, false);
  assert.equal(p.customers[0].truth.hasMoreFacts, true);
  assert.equal(p.customers[0].opportunities[0].description, undefined);
  assert.equal(p.customers[0].opportunities[0].lifecycle, 'open');
  assert.equal(p.customers[0].truth.currentState.evidenceRefCount, 1);
});
test('客户与单项合作隔离，客户资金不冒充商机资金，未匹配管理记录不进入正文', async () => {
  const i = input(); i.kind = 'cooperation'; i.scope = { recordId: 'a', cooperation: { kind: 'opportunity', recordId: 'o-a' } };
  i.customers[0].opportunities.push({ ...customer('x').opportunities[0], description: '其他商机秘密' });
  i.entries = [{ id: 'n1', scope: i.scope, data: { kind: 'evidence', status: 'draft', text: '候选目标', dimension: 'result' }, savedAt: '2026-10-15' }, { id: 'n2', scope: { recordId: 'b', cooperation: null }, data: { kind: 'premises', values: { business_goal: '客户乙秘密' } } }, { id: 'n3', scope: { recordId: 'a', cooperation: { kind: 'opportunity', recordId: 'o-unknown' } }, data: { kind: 'evidence', text: '未核验合作秘密' } }];
  const r = await buildOperatingDiscussion(i), p = payload(r);
  assert.equal(p.customers.length, 1); assert.equal(p.customers[0].opportunities.length, 1);
  assert.equal(p.customers[0].opportunities[0].amount, 100.01);
  assert.equal(p.customers[0].customerFunds.scope, 'customer-only');
  assert.equal(p.managementRecords[0].data.status, 'draft');
  assert.equal(p.customers[0].opportunities[0].aiCandidates.conditions, '预算待核实');
  assert.equal(/客户乙秘密|其他商机秘密|未核验合作秘密/.test(r.context), false);
  assert.equal(p.coverage.excludedManagementRecords, 1);
});
test('完整来源和组织身份决定项目背景与会话，切角色独立，标题内容变化仍续同场景', async () => {
  const i = input(); i.kind = 'cooperation'; i.scope = { recordId: 'a', cooperation: { kind: 'project', sourceId: 's1', originKey: 'org1', recordId: 'p1' } };
  i.projects.set('a', { status: 'ready', sourceId: 's1', items: [{ recordId: 'p1', customerRecordId: 'a', originKey: 'org1', projectName: '项目一', contractAmount: null }, { recordId: 'p1', customerRecordId: 'a', originKey: 'org2', projectName: '他组织秘密' }, { recordId: 'p2', customerRecordId: 'b', projectName: '客户乙项目秘密' }] });
  const first = await buildOperatingDiscussion(i);
  assert.match(first.scenario, /^[a-z][a-z0-9-]{0,63}$/);
  assert.equal(payload(first).customers[0].projects.items.length, 1);
  assert.equal(first.context.includes('秘密'), false);
  assert.equal(first.scenario, (await buildOperatingDiscussion({ ...i, readAt: '2026-10-16' })).scenario);
  assert.notEqual(first.scenario, (await buildOperatingDiscussion({ ...i, role: 'success' })).scenario);
  assert.notEqual(first.scenario, (await buildOperatingDiscussion({ ...i, scope: { ...i.scope, cooperation: { ...i.scope.cooperation, originKey: 'org2' } } })).scenario);
  await assert.rejects(buildOperatingDiscussion({ ...i, scope: { ...i.scope, cooperation: { ...i.scope.cooperation, sourceId: 'wrong' } } }), /合作/);
});
test('UTF-8长资料保留来源与金额并显式降为概况，不要求删除原文；非法身份仍拒绝', async () => {
  const i = input(); i.kind = 'customer'; i.scope = { recordId: 'a', cooperation: null };
  i.customers[0].opportunities[0].description = '字'.repeat(12000);
  const original = structuredClone(i), r = await buildOperatingDiscussion(i), p = payload(r);
  assert.ok(new TextEncoder().encode(r.context).byteLength <= 32768);
  assert.ok(r.coverageNotice); assert.equal(p.coverage.budget.mode, 'bounded-overview');
  assert.equal(p.customers[0].opportunities[0].description.excerpted, true);
  assert.equal(p.customers[0].opportunities[0].description.originalLength, 12000);
  assert.equal(p.customers[0].opportunities[0].amount, 100.01);
  assert.equal(p.customers[0].customerFunds.outstanding, 500.01);
  assert.deepEqual(i, original);
  await assert.rejects(buildOperatingDiscussion({ ...input(), kind: 'customer', scope: { recordId: 'missing', cooperation: null } }), /客户/);
  const duplicate = input(); duplicate.customers.push(duplicate.customers[0]);
  await assert.rejects(buildOperatingDiscussion(duplicate), /客户/);
});

test('千条管理记录与多项合作仍可打开，未纳入数可核对，当前合作性质和身份保持', async () => {
  for (const kind of ['customer', 'cooperation']) {
    const i = input(); i.kind = kind; i.scope = { recordId: 'a', cooperation: kind === 'cooperation' ? { kind: 'opportunity', recordId: 'o-a' } : null };
    i.entries = Array.from({ length: 1000 }, (_, n) => ({ id: 'note-' + n, scope: { recordId: 'a', cooperation: { kind: 'opportunity', recordId: 'o-a' } }, savedAt: '2026-10-15', data: { kind: 'evidence', dimension: 'quality', status: n ? 'confirmed' : 'draft', text: '观察依据'.repeat(1000), date: '2026-10-15', period: '本次合作' } }));
    const r = await buildOperatingDiscussion(i), p = payload(r);
    assert.ok(new TextEncoder().encode(r.context).byteLength <= 32768);
    assert.equal(p.coverage.budget.managementRecords.total, 1000);
    assert.equal(p.coverage.budget.managementRecords.included, p.managementRecords.length);
    assert.equal(p.coverage.budget.managementRecords.omitted, 1000 - p.managementRecords.length);
    assert.ok(p.coverage.budget.managementRecords.omitted > 0);
    assert.equal(p.managementRecords[0].data.status, 'draft');
    assert.equal(p.customers[0].opportunities[0].id, 'o-a');
    assert.equal(p.customers.length, 1); assert.equal(r.context.includes('客户b'), false);
  }
});

test('大目录部分覆盖须显式披露，不将局部商机/记录行数冒充全量', async () => {
  const i = input(); i.customers = Array.from({ length: 300 }, (_, n) => customer('large-' + n));
  const r = await buildOperatingDiscussion(i), p = payload(r), budget = p.coverage.budget;
  assert.ok(new TextEncoder().encode(r.context).byteLength <= 32768);
  assert.equal(budget.customers.total, 300);
  assert.equal(budget.customers.included, p.customers.length);
  assert.equal(budget.customers.omitted, 300 - p.customers.length);
  assert.ok(budget.customers.omitted > 0); assert.ok(r.coverageNotice);
  assert.equal(budget.opportunities.total, 300);
  assert.equal(budget.opportunities.included, p.customers.reduce((n, c) => n + c.opportunities.length, 0));
});
test('27客户长事实和管理正文只进入明确的组合短摘/索引，不丢客户和金额，完整正文仍留客户讨论', async () => {
  const i = input();
  i.customers = Array.from({ length: 27 }, (_, n) => customer('a' + n));
  for (const c of i.customers) { c.truth.currentState.text = '经营情况'.repeat(150); c.truth.currentState.evidenceRefs = ['opaque-reference'.repeat(300)]; c.truth.facts = [{ title: '客户反馈', evidenceSummary: '长事实'.repeat(600), evidenceRefs: ['evidence'], occurredAt: '2026-10-13' }]; }
  i.entries = i.customers.map((c, n) => ({ id: 'note' + n, scope: { recordId: c.id, cooperation: null }, savedAt: '2026-10-15', data: { kind: 'premises', values: { business_goal: '经营目标'.repeat(300) } } }));
  const r = await buildOperatingDiscussion(i), p = payload(r);
  assert.equal(p.customers.length, 27); assert.equal(p.managementRecords.length, 27);
  assert.equal(p.customers[0].truth.currentState.excerpted, true);
  assert.equal(p.customers[0].truth.currentState.originalLength, 600);
  assert.equal(p.managementRecords[0].data.values, undefined);
  assert.equal(new TextEncoder().encode(r.context).byteLength < 32768, true);
  const detail = payload(await buildOperatingDiscussion({ ...i, kind: 'customer', scope: { recordId: 'a0', cooperation: null } }));
  assert.equal(detail.customers[0].truth.currentState.text.length, 600);
  assert.equal(detail.managementRecords[0].data.values.business_goal.length, 1200);
});
test('经营日期与页面统一按上海归一化，保留API原值，不让模型把UTC日期当业务日', async () => {
  for (const kind of ['portfolio', 'customer', 'cooperation']) {
    const i = input(); i.kind = kind; i.scope = { recordId: 'a', cooperation: kind === 'cooperation' ? { kind: 'opportunity', recordId: 'o-a' } : null };
    i.customers[0].opportunities[0].closeDate = '2026-11-19T16:00:00+00:00';
    i.customers[0].opportunities[0].businessContext.nextDate = '2026-10-15T16:00:00+00:00';
    const p = payload(await buildOperatingDiscussion(i)), o = p.customers[0].opportunities[0];
    assert.equal(o.closeDate, '2026-11-20'); assert.equal(p.businessTimezone, 'Asia/Shanghai');
    assert.equal(kind === 'portfolio' ? o.nextDate : o.businessContext.nextDate, '2026-10-16');
    assert.equal(o.rawDateSources.closeDate, '2026-11-19T16:00:00+00:00');
  }
});
