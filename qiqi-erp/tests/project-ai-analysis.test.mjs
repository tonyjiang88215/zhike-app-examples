import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService, fixture, stage, task } from './helpers/project-workbench-fixture.mjs';

const tool = (await projectService('src/app/agents/project-assistant/analyze-project.tools.ts')).default;
const service = { analyzeAssistantProject: tool.execute };
const scope = { projectId: 'p1', stage: 'all', period: '7d' };

test('FIT-PWAI-004 普通分析默认交付折叠依据，明确表图请求才直接展开', async () => {
  fixture();
  const plain = await service.analyzeAssistantProject({ ...scope, view: 'effort' });
  assert.equal(plain.presentation, 'evidence');
  for (const presentation of ['table', 'chart']) {
    const explicit = await service.analyzeAssistantProject({ ...scope, view: 'effort', presentation });
    assert.equal(explicit.presentation, presentation);
    assert.deepEqual(explicit.metrics, plain.metrics);
    assert.deepEqual(explicit.rows, plain.rows);
  }
});

test('FIT-PWAI-004 分析保留ERP根项目负责人事实，不把阶段或任务分派人员当项目负责人', async () => {
  const owner = '李桐（根项目负责人）';
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].ownerUserId = 'project-owner'; list[0].ownerUser = { id: 'project-owner', name: owner };
    }
    return list;
  } });
  for (const view of ['delays', 'progress', 'effort']) {
    const result = await service.analyzeAssistantProject({ ...scope, view });
    assert.ok(result.notes.some(note => note.includes(owner)));
    assert.equal(result.owners.some(person => person.id === 'project-owner'), false);
    assert.ok(result.notes.length <= 12);
  }
});

test('FIT-PWAI-004 明确按阶段查看逾期只返回阶段，未指定层级继续分别列阶段与任务', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) list[0].stages[0].planEndDate = '2000-01-01';
    if (q.objectType === 'ProjectSchedule') list[0].tasks[0].scheduledFinish = '2000-01-01';
    return list;
  } });
  const stages = await service.analyzeAssistantProject({ ...scope, view: 'delays', level: 'stage' });
  assert.deepEqual(stages.rows.map(row => row.kind), ['stage']);
  assert.deepEqual(stages.metrics.map(item => item.value), [1]);
  const tasks = await service.analyzeAssistantProject({ ...scope, view: 'delays', level: 'task' });
  assert.deepEqual(tasks.rows.map(row => row.kind), ['task']);
  assert.deepEqual(tasks.metrics.map(item => item.value), [1]);
  const both = await service.analyzeAssistantProject({ ...scope, view: 'delays' });
  assert.deepEqual(both.rows.map(row => row.kind).sort(), ['stage', 'task']);
  assert.deepEqual(both.metrics.map(item => item.value), [1, 1]);
});

test('FIT-PWAI-004 阶段与任务累计工时分层计算；期间只裁剪业务记录', async () => {
  const f = fixture();
  const stages = await service.analyzeAssistantProject({ ...scope, view: 'effort' });
  assert.deepEqual(stages.metrics.map(m => m.value ?? null), [24, 28, 4]);
  assert.equal(stages.rows[0].source.id, 'stage:s1');
  assert.equal(stages.projectStageCount, 1);
  const tasks = await service.analyzeAssistantProject({ ...scope, view: 'effort', level: 'task', period: 'all' });
  assert.deepEqual(tasks.metrics.map(m => m.value ?? null), [24, 28, 4]);
  assert.equal(tasks.rows[0].source.id, 'task:t1');
  assert.deepEqual((await service.analyzeAssistantProject({ ...scope, view: 'effort', period: 'all' })).metrics, stages.metrics);
  assert.ok(f.calls.every(c => c.path === '/erx/api/v1/graphql'));
});

test('FIT-PWAI-004 缺失不是零；部分总额不冒充完整投入', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) { list[0].stages = [{ ...stage }, { ...stage, id: 's2', planHours: 0, workingHoursEffective: null }]; list[0].stagesCount = 2; }
    return list;
  } });
  const r = await service.analyzeAssistantProject({ ...scope, view: 'effort' });
  assert.deepEqual(r.metrics.map(m => m.value ?? null), [24, null, null]);
  assert.equal(r.unknownCount, 1);
  assert.equal(r.rows.find(r => r.source.id === 'stage:s2').plannedHours, 0);
  const filtered = await service.analyzeAssistantProject({ ...scope, view: 'effort', onlyOverPlan: true });
  assert.equal(filtered.rows.length, 1); assert.equal(filtered.unknownCount, 1);
});

test('FIT-PWAI-004 明确未完成且过原计划才算逾期；未知执行单列', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].stages = [{ ...stage, planEndDate: '2000-01-01' }, { ...stage, id: 's2', planEndDate: '2000-01-01', statusId: 'custom.unknown' }, { ...stage, id: 's3', planEndDate: '2000-01-01', statusId: 'TaskStatus.done' }]; list[0].stagesCount = 3;
    }
    return list;
  } });
  const r = await service.analyzeAssistantProject({ ...scope, view: 'delays' });
  assert.equal(r.metrics[0].value, 1);
  assert.equal(r.unknownCount, 2);
  assert.equal(r.rows.some(r => r.source.id === 'stage:s2' || r.source.id === 'stage:s3'), false);
  assert.ok(r.rows.find(r => r.source.id === 'stage:s1').overdueDays > 1);
});

test('FIT-PWAI-004 先过滤再分页，完整匹配数与图表页同源', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) { list[0].stagesCount = 26; list[0].stages = Array.from({ length: 26 }, (_, i) => ({ ...stage, id: i ? `s${i+1}` : 's1', name: `阶段${i}`, workingHoursEffective: i < 25 ? 30 : 0 })); }
    return list;
  } });
  const a = await service.analyzeAssistantProject({ ...scope, view: 'effort', onlyOverPlan: true });
  const b = await service.analyzeAssistantProject({ ...scope, view: 'effort', onlyOverPlan: true, offset: a.nextOffset });
  assert.equal(a.totalRows, 25); assert.equal(a.rows.length, 12); assert.equal(a.nextOffset, 12);
  assert.deepEqual(a.metrics, b.metrics);
  assert.equal(new Set([...a.rows, ...b.rows].map(r => r.source.id)).size, 24);
});

test('FIT-PWAI-004 不可读来源保留未知，撤权/错阶段/额外参数拒绝', async () => {
  const f = fixture({ mutate(q, list) { if (q.objectType === 'WorkTask') throw new Error('permission_denied'); return list; } });
  const r = await service.analyzeAssistantProject({ ...scope, view: 'delays' });
  assert.equal(r.coverage.tasks, 'unavailable'); assert.equal(r.metrics[1].value, undefined);
  f.port.denied = true;
  await assert.rejects(service.analyzeAssistantProject({ ...scope, view: 'progress' }), /permission_denied/);
  fixture();
  await assert.rejects(service.analyzeAssistantProject({ ...scope, view: 'effort', stage: 'foreign' }), /project_ai_stage_invalid/);
  await assert.rejects(service.analyzeAssistantProject({ ...scope, view: 'effort', userId: 'admin' }), /project_input_invalid/);
  await assert.rejects(service.analyzeAssistantProject({ ...scope, view: 'effort', offset: 1 }), /project_ai_offset_invalid/);
});

test('FIT-PWAI-004 进展来源包含任务实际完成，排除未来与无日期记录', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'ProjectSchedule') list[0].tasks = [{ ...task, actualFinish: '2000-01-01' }];
    if (q.fields.some(f => f.fieldName === 'progress')) return [{ id: 'p1', progressCount: 2, progress: [{ id: 'r1', projectId: 'p1', projectStageId: 's1', businessDate: '2999-01-01', description: '未来' }, { id: 'r2', projectId: 'p1', projectStageId: 's1', description: '无日期' }] }];
    return list;
  } });
  const r = await service.analyzeAssistantProject({ ...scope, period: 'all', view: 'progress' });
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].source.id, 'task:t1');
  assert.equal(r.undatedExcluded, 1); assert.equal(r.futureExcluded, 1);
});
