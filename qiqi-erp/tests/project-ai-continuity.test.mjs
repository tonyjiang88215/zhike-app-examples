import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService, fixture, task } from './helpers/project-workbench-fixture.mjs';

const tool = (await projectService('src/app/agents/project-assistant/analyze-project.tools.ts')).default;
const read = (await projectService('src/app/agents/project-assistant/read-project.tools.ts')).default;
const chat = await projectService('src/shared/project-chat.ts');
const workbench = await projectService();
const scope = { projectId: 'p1', stage: 'all', period: 'all', view: 'effort', level: 'task' };
function peopleFixture() {
  return fixture({ mutate(q, list) {
    if (q.objectType === 'ProjectSchedule') { list[0].tasks = [
      { ...task, id: 't1', assignments: [{ id: 'a1', taskId: 't1', userId: 'u1', user: { id: 'u1', name: '同名人员' }, scheduledDuration: 3 }] },
      { ...task, id: 't2', name: '另一项任务', workingHoursEffective: 40, assignments: [{ id: 'a2', taskId: 't2', userId: 'u2', user: { id: 'u2', name: '同名人员' }, scheduledDuration: 4 }] },
    ]; list[0].tasksCount = 2; }
    return list;
  } });
}
test('FIT-PWAI-004 同名人员按真实ID过滤，指标与图表先过滤再计算', async () => {
  const f = peopleFixture();
  const all = await tool.execute(scope);
  assert.deepEqual(all.owners.map(p => p.id).sort(), ['u1', 'u2']);
  const selected = await tool.execute({ ...scope, ownerId: 'u2', presentation: 'table' });
  assert.deepEqual(selected.metrics.map(m => m.value), [32, 40, 8]);
  assert.deepEqual(selected.rows.map(r => r.source.id), ['task:t2']);
  assert.equal(selected.ownerName, '同名人员');
  assert.equal(selected.presentation, 'table');
  assert.ok(f.calls.every(c => c.path === '/erx/api/v1/graphql'));
});
test('FIT-PWAI-004 单条记录范围与表达变化保持数值、顺序及来源，拒绝伪造', async () => {
  peopleFixture();
  const table = await tool.execute({ ...scope, sourceIds: ['task:t1'], presentation: 'table' });
  const chart = await tool.execute({ ...scope, sourceIds: ['task:t1'], presentation: 'chart' });
  assert.equal(table.totalRows, 1);
  assert.deepEqual(table.metrics, chart.metrics);
  assert.deepEqual(table.rows, chart.rows);
  await assert.rejects(tool.execute({ ...scope, sourceIds: ['task:foreign'] }), /project_ai_source/);
  await assert.rejects(tool.execute({ ...scope, ownerId: 'foreign' }), /project_ai_owner/);
  await assert.rejects(tool.execute({ ...scope, presentation: 'invented' }), /project_ai_analysis/);
});
test('FIT-PWAI-004 按负责人分组使用ID并保留多人不重复相加说明', async () => {
  peopleFixture();
  const r = await tool.execute({ ...scope, groupBy: 'owner' });
  assert.deepEqual(r.rows.map(x => x.ownerId).sort(), ['u1', 'u2']);
  assert.ok(r.rows.every(x => x.kind === 'owner'));
  assert.deepEqual(r.metrics.map(m => m.value), [56, 68, 12]);
});
test('FIT-PWAI-004 全部未分派的逾期及投入保留总计和未分组数，不构造虚拟负责人', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'ProjectSchedule') Object.assign(list[0].tasks[0], { scheduledFinish: '2020-01-01', assignments: [], assignmentsCount: 0 });
    return list;
  } });
  for (const view of ['delays', 'effort']) {
    const result = await tool.execute({ ...scope, view, groupBy: 'owner' });
    if (view === 'delays') assert.deepEqual(result.metrics.map(m => m.value), [1]);
    else assert.equal(result.metrics[1].value, 28);
    assert.equal(result.coverage.ownerGrouping.ungroupedCount, 1);
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.owners, []);
  }
});
test('FIT-PWAI-004 已分派和未分派混合、多人员任务同时归组仍保持唯一任务总额', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'ProjectSchedule') {
      list[0].tasks = [
        { ...task, assignmentsCount: 2, assignments: [{ id: 'a1', taskId: 't1', userId: 'u1', user: { id: 'u1', name: '人员甲' }, scheduledDuration: 1 }, { id: 'a2', taskId: 't1', userId: 'u2', user: { id: 'u2', name: '人员乙' }, scheduledDuration: 1 }] },
        { ...task, id: 't2', assignmentsCount: 0, assignments: [], workingHoursEffective: 12 },
      ];
      list[0].tasksCount = 2;
    }
    return list;
  } });
  const result = await tool.execute({ ...scope, groupBy: 'owner' });
  assert.equal(result.metrics[1].value, 40);
  assert.equal(result.coverage.ownerGrouping.ungroupedCount, 1);
  assert.deepEqual(result.rows.map(row => row.ownerId).sort(), ['u1', 'u2']);
  assert.deepEqual(result.rows.map(row => row.effectiveHours), [28, 28]);
});
test('FIT-PWAI-004 取消负责人分组按任务核对，保留唯一逾期任务总数且不混入阶段', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'ProjectSchedule') list[0].tasks[0].scheduledFinish = '2020-01-01';
    return list;
  } });
  const grouped = await tool.execute({ ...scope, view: 'delays', groupBy: 'owner' });
  const details = await tool.execute({ ...scope, view: 'delays' });
  assert.deepEqual(details.metrics, grouped.metrics);
  assert.ok(details.rows.every(row => row.kind === 'task'));
  assert.equal(details.rows.length, 1);
});
test('FIT-PWAI-004 负责人进展在部分来源不可读时保留任务范围和缺口，不崩溃或补零', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.some(f => f.fieldName === 'progress')) throw new Error('permission_denied');
    return list;
  } });
  const result = await tool.execute({ ...scope, view: 'progress', ownerId: 'u1' });
  assert.equal(result.coverage.reports, 'unavailable');
  assert.equal(result.ownerId, 'u1');
  assert.equal(result.metrics.length, 2);
  assert.equal(result.metrics[0].value, 1);
  assert.ok(result.rows.every(row => row.kind === 'task'));
});
test('FIT-PWAI-001 具体资料引用由服务端重读，失权不回退旧快照', async () => {
  const f = peopleFixture();
  const r = await read.execute({ projectId: 'p1', stage: 'all', period: 'all', sourceIds: ['report:r1'] });
  assert.equal(r.totalSources, 1); assert.equal(r.sources[0].id, 'report:r1');
  await assert.rejects(read.execute({ projectId: 'p1', stage: 'all', period: 'all', sourceIds: ['report:foreign'] }), /project_ai_source/);
  f.port.denied = true;
  await assert.rejects(read.execute({ projectId: 'p1', stage: 'all', period: 'all', sourceIds: ['report:r1'] }), /permission_denied/);
});

test('FIT-PWAI-005 当前引用只冻结定位符，伪造名称和工时不能成为事实', async () => {
  peopleFixture(); const value = await workbench.readProjectWorkbench({ projectId: 'p1' });
  const ref = chat.projectSourceReference(value, 'task:t1');
  ref.label = '伪造标题'; ref.value.effectiveHours = 999;
  const [prepared] = chat.prepareProjectReferences(value, [ref]);
  assert.equal(prepared.label, '编写诊断');
  assert.equal(prepared.snapshot.sourceId, 'task:t1');
  assert.equal(Object.hasOwn(prepared.snapshot, 'effectiveHours'), false);
  assert.throws(() => chat.prepareProjectReferences(value, [{ ...ref, value: { projectId: 'p2', sourceId: 'task:t1' } }]), /reference_changed/);
  value.tasks = { status: 'unavailable', code: 'denied' };
  assert.throws(() => chat.prepareProjectReferences(value, [ref]), /reference_changed/);
  assert.ok(chat.projectChatSources(value).every(s => s.kind !== 'task'));
});

test('FIT-PWAI-005 已读成果可从来源询问，仍只携带可重读定位符', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.some(f => f.fieldName === 'deliverables')) list[0] = { id: 'p1', deliverablesCount: 1, deliverables: [{ id: 'd1', projectId: 'p1', projectStageId: 's1', name: '诊断初稿', submitTime: '2026-10-14', attachmentsCount: 0 }] };
    return list;
  } });
  const value = await workbench.readProjectWorkbench({ projectId: 'p1' });
  const ref = chat.projectSourceReference(value, 'deliverable:d1');
  const [prepared] = chat.prepareProjectReferences(value, [ref]);
  assert.equal(prepared.snapshot.sourceId, 'deliverable:d1');
  assert.equal(prepared.snapshot.kind, 'deliverable');
  const result = await read.execute({ projectId: 'p1', stage: 's1', period: 'all', sourceIds: [prepared.snapshot.sourceId] });
  assert.deepEqual(result.sources.map(source => source.id), ['deliverable:d1']);
});

test('FIT-PWAI-005 旧结果请求保持人员和来源范围，剔除前端数值', () => {
  const original = { ...scope, ownerId: 'u1', sourceIds: ['task:t1'], presentation: 'table', metrics: [{ value: 999 }] };
  const request = chat.projectAnalysisRequest(original);
  assert.equal(request.ownerId, 'u1'); assert.deepEqual(request.sourceIds, ['task:t1']);
  assert.equal(Object.hasOwn(request, 'metrics'), false);
  assert.throws(() => chat.projectAnalysisRequest({ ...scope, offset: 1 }), /reference_changed/);
});
