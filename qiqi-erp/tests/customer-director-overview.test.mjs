import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['src/app/pages/customer-operations/overview-model.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const customer = id => ({ id, name: id, opportunities: [], opportunityStatus: 'ready', summaryOnly: true, truth: { status: 'ready', facts: [], currentState: null, ongoingStates: [], asOf: '2026-10-14' } });
const opportunity = (id, lifecycle, nextDate = '2026-10-22') => ({ id, name: id, lifecycle, stage: '任意自定义阶段', amount: 90000, closeDate: null, businessContext: { nextAction: '范围核对', nextDate } });
test('日期由结构化字段生成，关闭/未知商机保留实际状态，不从正文或阶段名称猜日期', () => {
 const c = customer('a1'); c.opportunities = [opportunity('o1', 'open'), opportunity('o2', 'won'), opportunity('o3', null)];
 c.truth.facts = [{ title: '下周续约', occurredAt: '2026-10-14', evidenceRefs: [] }];
 const events = m.operatingDates([c], new Map(), []);
 assert.equal(events.length, 3);assert.equal(events.find(e => e.scope.cooperation.recordId === 'o2').lifecycle, 'won');
 assert.equal(events.find(e => e.scope.cooperation.recordId === 'o3').lifecycle, null);
 assert.equal(m.dateWindow(events, '2026-10-14', 30).future.length, 3);
 assert.equal(m.dateWindow(events, '2026-11-01', 30).past.length, 3);
});
test('客户到期日与资金仍属客户，不分配项目；缺日期不补造，跨年时间窗完整', () => {
 const c = customer('a1'), erp = new Map([['a1', { accountId: 'a1', snapshotDate: '2026-10-13', contractExpiresAt: '2026-12-31', outstanding: 5990000 }]]);
 const events = m.operatingDates([c], erp, []);assert.equal(events.length, 1);assert.equal(events[0].scope.cooperation, null);
 assert.equal(m.dateWindow(events, '2026-10-14', 30).future.length, 0);assert.equal(m.dateWindow(events, '2026-10-14', 90).future.length, 1);
 assert.equal(m.businessDate('2026-02-30'), null);assert.equal(m.businessDate('2026-02-30T00:00:00Z'), null);assert.equal(m.businessDate('2026-10-14T18:00:00Z'), '2026-10-15');
 assert.equal(m.operatingDates([c], new Map(), []).length, 0);
});
test('管理回顾按完整合作身份，失权客户排除，成果反馈不借用标准草稿或客户层归属', () => {
 const c = customer('a1'), scope = { recordId: 'a1', cooperation: { kind: 'project', sourceId: 'src', originKey: 'org1', recordId: 'p1' } };
 const record = (id, scope, data) => ({ id, scope, savedAt: '2026-10-14', cooperationLabel: '项目', data });
 const entries = [record('r', scope, { kind: 'arrangement', due: '2026-10-22', next: '回顾', conclusion: '安排' }), record('lost', { ...scope, recordId: 'a2' }, { kind: 'arrangement', due: '2026-10-25' }), record('draft', scope, { kind: 'evidence', dimension: 'result', status: 'draft', text: '草稿' }), record('std', scope, { kind: 'evidence', dimension: 'standard', status: 'confirmed', text: '标准' }), record('feedback', scope, { kind: 'evidence', dimension: 'quality', status: 'observed', text: '质量反馈' })];
 const events = m.operatingDates([c], new Map(), entries);assert.equal(events.length, 1);assert.deepEqual(events[0].scope, scope);
 assert.deepEqual(m.customerFeedback(entries, 'a1').map(e => e.id), ['feedback']);
 assert.equal(m.customerFeedback(entries, 'a2').length, 0);
});
test('管理日期仅保留同一合作最新安排，来源或组织不同的合作不被合并；项目日期只来自已读取明细', () => {
 const c = customer('a1'), scope = { recordId: 'a1', cooperation: { kind: 'project', sourceId: 's', originKey: 'org1', recordId: 'p' } };
 const row = (id, savedAt, due, originKey = 'org1') => ({ id, savedAt, scope: { ...scope, cooperation: { ...scope.cooperation, originKey } }, data: { kind: 'arrangement', due, conclusion: id } });
 const entries = [row('old', '2026-10-10', '2026-10-22'), row('new', '2026-10-14', '2026-11-10'), row('other', '2026-10-12', '2026-10-25', 'org2')];
 const projects = new Map([['a1', { status: 'ready', sourceId: 's', items: [{ recordId: 'p', originKey: 'org1', customerRecordId: 'a1', projectName: '交付', plannedStart: '2026-10-20', plannedEnd: '2026-12-31', snapshotDate: '2026-10-13' }, { recordId: 'bad', customerRecordId: 'a2', plannedEnd: '2026-11-11' }] }]]);
 const dates = m.operatingDates([c], new Map(), entries, projects);
 assert.deepEqual(dates.filter(e => e.nature === '管理回顾').map(e => e.id).sort(), ['management:new', 'management:other']);
 const end = dates.find(e => e.date === '2026-12-31');assert.equal(end.scope.cooperation.originKey, 'org1');assert.equal(end.scope.cooperation.sourceId, 's');
 assert.equal(dates.some(e => e.scope.cooperation?.recordId === 'bad'), false);
 assert.equal(m.dateWindow(dates, '2026-10-14', 90).future.length, 4);
});
