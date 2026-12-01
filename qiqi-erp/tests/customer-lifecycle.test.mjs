import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const compiled = await build({ entryPoints: ['src/app/pages/customer-operations/lifecycle-model.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { cooperationsFor, resolveCooperation, cooperationEvents, managementIssues } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
const customer = { id: 'a1', name: '客户甲', opportunities: [{ id: 'o1', name: '下一期合作', amount: 72000, stage: '需求确认', closeDate: '2026-11-20', description: '预算尚未确认', quotes: [] }], opportunityStatus: 'ready', truth: { status: 'ready', ongoingStates: [], facts: [] }, events: [], sourceStates: { note: 'ready', task: 'ready', activity: 'ready' } };
const projects = { status: 'ready', sourceId: 'source1', items: [{ recordId: 'p1', projectCode: 'XM001', projectName: '已交付项目', customerRecordId: 'a1', contractAmount: null, businessStatus: '进行中' }, { recordId: 'p2', projectCode: 'XM002', projectName: '实施项目', customerRecordId: 'a1', contractAmount: 30000, businessStatus: '未开始' }] };

test('旧项目和新商机逐项保持身份，金额与状态不借用客户汇总', () => {
  const rows = cooperationsFor(customer, projects);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].amount, null);
  assert.equal(rows[1].amount, 30000);
  assert.equal(rows[2].amount, 72000);
  assert.equal(rows[0].status, '进行中');
  assert.equal(rows[0].phase, null);
  assert.equal(new Set(rows.map(row => row.key)).size, 3);
  assert.equal(resolveCooperation(rows, rows[0].key).ref.recordId, 'p1');
  assert.equal(resolveCooperation(rows, 'opportunity:outside'), null);
  assert.equal(resolveCooperation(rows, ''), null);
  assert.equal(resolveCooperation(rows, undefined).ref.recordId, 'p1');
  assert.equal(cooperationsFor({ ...customer, opportunityStatus: 'denied' }, projects).length, 2);
  assert.equal(cooperationsFor(customer, { ...projects, items: [{ ...projects.items[0], customerRecordId: 'other' }] }).length, 1);
});

test('没有明确合作关联的客户记录只作背景，不证明当前项目或商机', () => {
  const rows = cooperationsFor(customer, projects);
  const events = [{ id: 'n1', kind: 'note', relatedRecords: [{ objectSlug: 'accounts', recordId: 'a1' }] }, { id: 'n2', kind: 'note', relatedRecords: [{ objectSlug: 'accounts', recordId: 'a1' }, { objectSlug: 'opportunities', recordId: 'o1' }] }, { id: 'n3', kind: 'note', relatedRecords: [{ objectSlug: 'opportunities', recordId: 'other' }] }];
  assert.deepEqual(cooperationEvents({ ...customer, events }, rows[0]).scoped, []);
  assert.deepEqual(cooperationEvents({ ...customer, events }, rows[2]).scoped.map(row => row.id), ['n2']);
  assert.deepEqual(cooperationEvents({ ...customer, events }, rows[2]).background.map(row => row.id), ['n1']);
});

test('管理议题依赖结构化数据；未知不当零，不由普通笔记推断生命周期', () => {
  const erp = { overdueReceivables: 18500, overdueProjects: 2 };
  assert.deepEqual(managementIssues(customer, erp), ['receivable', 'delivery', 'growth']);
  assert.deepEqual(managementIssues({ ...customer, opportunityStatus: 'denied' }, undefined), []);
  assert.deepEqual(managementIssues({ ...customer, opportunities: [], events: [{ kind: 'note', body: '续约客户已认可' }] }, { overdueReceivables: 0, overdueProjects: 0 }), []);
});
