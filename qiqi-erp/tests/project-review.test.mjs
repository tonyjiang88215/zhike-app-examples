import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService } from './helpers/project-workbench-fixture.mjs';
const { reviewPeriodWindow, projectRecentRecords, projectNextPlan, scopedProjectReviewItems } = await projectService('src/shared/project-review.ts');
const ready = data => ({ status: 'ready', data });
function value() {
  return { asOfDate: '2026-10-16', readAt: '2026-10-16T02:00:00Z', project: { id: 'p1', name: '项目甲', currentStageId: 'a', plannedFinish: '2026-11-30', stages: ready([
    { id: 'a', name: '诊断', plannedFinish: '2026-09-30', done: false, requiresDeliverable: true, submittedCount: 0 },
    { id: 'b', name: '蓝图', plannedFinish: '2026-10-22', done: false, requiresDeliverable: false, submittedCount: 1 },
  ]) }, reports: ready([
    { id: 'r1', stageId: 'b', date: '2026-10-14', text: '本阶段汇报', author: '甲' },
    { id: 'old', stageId: 'b', date: '2026-09-01', text: '旧汇报' },
    { id: 'no-date', stageId: null, date: null, text: '无日期不能算本期' },
    { id: 'future', stageId: 'b', date: '2026-10-20', text: '未来业务日期' },
  ]), deliverables: ready([{ id: 'd1', name: '蓝图', stageId: 'b', submittedAt: '2026-10-15', text: '内部原文不得进入客户背景' }]), tasks: ready([
    { id: 't1', name: '已完成访谈', stageId: 'b', done: true, actualFinish: '2026-10-13', plannedFinish: '2026-10-01', owners: ['甲'] },
    { id: 'plan-only', name: '只是计划', stageId: 'b', done: false, actualFinish: null, plannedFinish: '2026-10-20', owners: ['乙'] },
    { id: 'future-done', name: '未来完成待核对', stageId: 'b', done: true, actualFinish: '2026-10-30', plannedFinish: '2026-10-30', owners: [] },
  ]) };
}
test('期间按观察日包含首尾，跨月及闰年按自然日计算', () => {
  assert.deepEqual(reviewPeriodWindow('7d', '2026-10-16'), { from: '2026-10-10', to: '2026-10-16' });
  assert.deepEqual(reviewPeriodWindow('7d', '2024-03-01'), { from: '2024-02-24', to: '2024-03-01' });
  assert.deepEqual(reviewPeriodWindow('all', '2026-10-16'), { from: null, to: '2026-10-16' });
});
test('近况只使用所选阶段真实业务日期，计划不冒充完成、未来日期不冒充已发生', () => {
  const p = value(), original = structuredClone(p), recent = projectRecentRecords(p, { stage: 'b', period: '7d' });
  assert.deepEqual(recent.dated.map(r => r.id), ['deliverable:d1', 'report:r1', 'task-completed:t1']);
  assert.equal(recent.undated.length, 0); assert.equal(recent.future.length, 2);
  assert.equal(recent.latestReport.date, '2026-10-14'); assert.equal(recent.latestDeliverable.date, '2026-10-15');
  assert.deepEqual(p, original);
  assert.deepEqual(projectRecentRecords(p, { stage: 'unassigned', period: '7d' }).undated.map(r => r.id), ['report:no-date']);
  assert.equal(projectRecentRecords(p, { stage: 'all', period: '7d' }).dated.length, 3);
});
test('下一个原计划节点按日期选取并尊重阶段，来源不可读不制造日期或零记录', () => {
  const p = value(); assert.equal(projectNextPlan(p, 'b').sourceId, 'task:plan-only'); assert.equal(projectNextPlan(p, 'a'), null);
  p.tasks = { status: 'unavailable', code: 'denied' }; p.reports = { status: 'unavailable', code: 'denied' };
  assert.equal(projectNextPlan(p, 'b').sourceId, 'stage:b');
  const recent = projectRecentRecords(p, { stage: 'b', period: '30d' }); assert.equal(recent.latestReport, null); assert.equal(recent.dated.length, 1);
});
test('复盘选择与阶段/期间一致，原计划和无日期来源分别表达', () => {
  const p = value(), items = scopedProjectReviewItems(p, { stage: 'b', period: '7d' });
  assert.deepEqual(items.slice(0, 4).map(i => i.id), ['project-summary', 'deliverable:d1', 'report:r1', 'task-completed:t1']); assert.ok(items.some(i => i.id === 'report:r1')); assert.ok(items.some(i => i.id === 'deliverable:d1'));
  assert.equal(items.some(i => ['stage:a', 'report:old', 'report:future'].includes(i.id)), false);
  assert.equal(items.find(i => i.id === 'task-completed:t1').internalOnly, true);
  const unassigned = scopedProjectReviewItems(p, { stage: 'unassigned', period: '7d' });
  assert.equal(unassigned.find(i => i.id === 'report:no-date').recordDate, null);
});
