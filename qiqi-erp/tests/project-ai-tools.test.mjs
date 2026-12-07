import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService, fixture } from './helpers/project-workbench-fixture.mjs';

const service = await projectService('src/server/project-workbench/assistant.ts');
const customerTool = (await projectService('src/app/agents/project-customer-assistant/read-project.tools.ts')).default;
const scope = { projectId: 'p1', stage: 'all', period: 'all' };
const draft = () => ({ ...scope, kind: 'review', revision: 'draft-0', title: '项目复盘', sections: [{ heading: '待核对事项', body: '请确认补充范围。', refs: ['project', 'report:r1'] }] });

test('FIT-PWAI-001 内部工具读取真实投影，客户固定用途不交付内部汇报或工时', async () => {
  const f = fixture();
  const internal = await service.readAssistantProject(scope, 'internal');
  assert.ok(internal.sources.some(x => x.id === 'report:r1'));
  assert.ok(internal.sources.some(x => x.text.includes('28')));
  const customer = await service.readAssistantProject(scope, 'customer');
  assert.equal(customer.sources.some(x => x.id.startsWith('report:') || x.id.startsWith('task:')), false);
  assert.equal(customer.sources.some(x => /累计计划工时|累计生效工时/.test(x.text)), false);
  assert.ok(customer.sources.some(x => x.id === 'project'));
  assert.ok(f.calls.every(x => x.path === '/erx/api/v1/graphql'));
  assert.ok(f.port.identities >= 2);
});

test('FIT-PWAI-001 实际客户工具execute固定用途，模型不能传audience扩大读取', async () => {
  fixture();
  const value = await customerTool.execute(scope);
  assert.equal(value.audience, 'customer');
  assert.equal(value.sources.some(s => s.id === 'report:r1'), false);
  await assert.rejects(customerTool.execute({ ...scope, audience: 'internal' }), /project_input_invalid/);
});

test('FIT-PWAI-001 只返回指定页的来源，未来与无日期汇报不混入期间', async () => {
  fixture({ mutate(q, list) {
    if (q.fields.some(x => x.fieldName === 'progress')) return [{ id: 'p1', progressCount: 18, progress: Array.from({ length: 18 }, (_, i) => ({ id: `report-${i}`, projectId: 'p1', projectStageId: 's1', businessDate: i === 16 ? '2099-01-01' : i === 17 ? null : '2026-10-14', description: '原作者汇报' })) }];
    return list;
  } });
  const first = await service.readAssistantProject(scope, 'internal');
  assert.equal(first.sources.length, 12); assert.equal(first.nextOffset, 12); assert.equal(first.undatedExcluded, 1);
  const second = await service.readAssistantProject({ ...scope, offset: first.nextOffset }, 'internal');
  assert.equal(second.nextOffset, undefined);
  assert.equal([...first.sources, ...second.sources].some(s => s.id === 'report:report-16' || s.id === 'report:report-17'), false);
  assert.equal(new Set([...first.sources, ...second.sources].map(s => s.id)).size, first.totalSources);
});

test('FIT-PWAI-001 候选重读引用；客户拒绝内部引用、错项目阶段与未知字段', async () => {
  fixture();
  const value = await service.suggestAssistantReview(draft(), 'internal');
  assert.equal(value.audience, 'internal');
  assert.ok(value.sources.find(x => x.id === 'report:r1'));
  await assert.rejects(service.suggestAssistantReview(draft(), 'customer'), /project_ai_kind|project_ai_source/);
  await assert.rejects(service.readAssistantProject({ ...scope, stage: 'other-project-stage' }, 'internal'), /project_ai_stage/);
  await assert.rejects(service.readAssistantProject({ ...scope, memberId: 'admin' }, 'internal'), /project_input_invalid/);
  await assert.rejects(service.suggestAssistantReview({ ...draft(), sections: [{ heading: '伪造', body: '已验收', refs: ['deliverable:foreign'] }] }, 'internal'), /project_ai_source/);
});

test('FIT-PWAI-001 撤权、部分不可读与有界来源不伪造空成功', async () => {
  const f = fixture();
  const before = await service.readAssistantProject(scope, 'internal');
  f.port.denied = true;
  await assert.rejects(service.suggestAssistantReview(draft(), 'internal'), /permission_denied/);
  assert.ok(before.sources.length);
  fixture({ mutate(q, list) { return q.fields.some(x => x.fieldName === 'progress') ? [{ id: 'p1', progressCount: 1, progress: [] }] : list; } });
  const partial = await service.readAssistantProject(scope, 'internal');
  assert.equal(partial.coverage.reports, 'unavailable');
  assert.equal(partial.sources.some(x => x.id === 'report:r1'), false);
  await assert.rejects(service.suggestAssistantReview(draft(), 'internal'), /project_ai_source/);
});
