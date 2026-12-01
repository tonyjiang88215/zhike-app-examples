import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService, fixture, stage } from './helpers/project-workbench-fixture.mjs';

const service = await projectService('src/server/project-workbench/analysis.ts');
const { readProjectEffortReport: report } = await projectService('src/server/project-workbench/effort-report.ts');
const query = { projectId: 'p1', view: 'effort', stage: 'all', level: 'stage', period: 'all' };

test('FIT-PWAI-008 完整投入分组独立于12条明细页，同一次读取且保持真实来源身份', async () => {
  const f = fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].stagesCount = 26;
      list[0].stages = Array.from({ length: 26 }, (_, i) => ({ ...stage, id: `s${i + 1}`, name: `阶段${i + 1}`, planHours: 2, workingHoursEffective: i + 1 }));
    }
    return list;
  } });
  const data = await service.analyzeProjectData(query);
  assert.equal(data.result.rows.length, 12);
  assert.equal(data.matchingRows.length, 26);
  assert.equal(new Set(data.matchingRows.map(row => row.source.id)).size, 26);
  assert.deepEqual(data.result.metrics.map(m => m.value), [52, 351, 299]);
  assert.equal(data.matchingRows.reduce((n, row) => n + row.effectiveHours, 0), 351);
  assert.equal(f.port.identities, 1);
  const next = await service.analyzeProjectData({ ...query, offset: 12 });
  assert.deepEqual(next.matchingRows, data.matchingRows);
  assert.deepEqual(next.result.metrics, data.result.metrics);
});

test('FIT-PWAI-008 App读取完整分组与分页依据，聊天仍只交付明细页', async () => {
  const f = fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].stagesCount = 26;
      list[0].stages = Array.from({ length: 26 }, (_, i) => ({ ...stage, id: `s${i + 1}`, name: `阶段${i + 1}`, planHours: 2, workingHoursEffective: i + 1 }));
    }
    return list;
  } });
  const r = await report({ ...query, offset: 12 });
  assert.equal(r.groups.length, 26);
  assert.equal(r.details.rows.length, 12);
  assert.equal(r.details.offset, 12);
  assert.equal(r.details.nextOffset, 24);
  assert.deepEqual(r.totals.map(m => m.value), [52, 351, 299]);
  assert.equal(r.query.offset, undefined);
  assert.equal(r.groups.some(g => 'source' in g), false);
  assert.equal(f.port.identities, 1);
  const chat = await service.analyzeAssistantProject(query);
  assert.equal(chat.groups, undefined);
  assert.equal(chat.rows.length, 12);
});

test('FIT-PWAI-008 App查询重新授权，拒绝伪造身份/跨项目阶段及非投入查询', async () => {
  const f = fixture();
  await assert.rejects(report({ ...query, tenantId: 'other' }), /project_input_invalid/);
  await assert.rejects(report({ ...query, stage: 'foreign' }), /project_ai_stage_invalid/);
  await assert.rejects(report({ ...query, view: 'progress' }), /project_effort_report_view_invalid/);
  f.port.denied = true;
  await assert.rejects(report(query), /permission_denied/);
  fixture({ hidden: true });
  await assert.rejects(report(query), /project_not_visible/);
});

test('FIT-PWAI-008 超输出预算失败，不将截断分组声明为完整结果', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].stagesCount = 1000;
      list[0].stages = Array.from({ length: 1000 }, (_, i) => ({ ...stage, id: `s${i + 1}`, name: '阶段'.repeat(150) }));
    }
    return list;
  } });
  await assert.rejects(report(query), /project_effort_report_size_exceeded/);
});

test('FIT-PWAI-008 过滤后的完整范围保留零与未知，不把不可读当空成功', async () => {
  fixture({ mutate(q, list) {
    if (q.objectType === 'Project' && q.fields.includes('stagesCount')) {
      list[0].stagesCount = 3;
      list[0].stages = [{ ...stage, planHours: 0, workingHoursEffective: 0 }, { ...stage, id: 's2', planHours: 2, workingHoursEffective: null }, { ...stage, id: 's3', planHours: 2, workingHoursEffective: 5 }];
    }
    return list;
  } });
  const all = await service.analyzeProjectData(query);
  assert.equal(all.matchingRows.find(row => row.source.id === 'stage:s1').effectiveHours, 0);
  assert.equal(all.matchingRows.find(row => row.source.id === 'stage:s2').effectiveHours, null);
  assert.equal(all.result.metrics[1].value, null);
  const over = await service.analyzeProjectData({ ...query, onlyOverPlan: true });
  assert.deepEqual(over.matchingRows.map(row => row.source.id), ['stage:s3']);
  assert.equal(over.result.unknownCount, 1);
  fixture({ mutate(q, list) { if (q.objectType === 'Project' && q.fields.includes('stagesCount')) list[0].stagesCount = 2; return list; } });
  const missing = await service.analyzeProjectData(query);
  assert.equal(missing.result.coverage.stages, 'unavailable');
  assert.equal(missing.result.metrics[0].value, null);
  assert.deepEqual(missing.matchingRows, []);
});
