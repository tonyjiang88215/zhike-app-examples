import test from 'node:test';
import assert from 'node:assert/strict';
import { projectService, fixture, task } from './helpers/project-workbench-fixture.mjs';
const api = await projectService();
const finance = await projectService('src/server/project-workbench/finance.ts');

test('FIT-PW-001 根项目、完整子来源与工时口径形成可回查 DTO，零业务写入', async () => {
  const f = fixture(); const result = await api.readProjectWorkbench({ projectId: 'p1' });
  assert.equal(f.port.identities, 1); assert.equal(result.project.id, 'p1');
  assert.equal(result.tasks.status, 'ready'); assert.equal(result.tasks.data[0].plannedHours, 24); assert.equal(result.tasks.data[0].effectiveHours, 28);
  assert.equal(result.reports.data[0].text, '客户提出补充范围，尚未确认。');
  assert.ok(f.calls.every(q => q.path === '/erx/api/v1/graphql')); assert.ok(f.calls.slice(1).every(q => q.variables?.projectId === 'p1'));
});
test('FIT-PW-001 其他项目任务、不完整子表和未知状态不成为完整交付事实', async () => {
  fixture({ foreignTask: true }); assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).tasks.status, 'unavailable');
  const f = fixture(); f.root.stagesCount = 2;
  assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).project.stages.status, 'unavailable');
  fixture({ mutate: (q, rows) => q.fields.some(f => f.fieldName === 'progress') ? [{ id: 'p1', progressCount: 2, progress: [] }] : rows });
  assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).reports.status, 'unavailable');
});
test('FIT-PW-001 根失权或非法输入阻止子来源，禁止身份字段与注入', async () => {
  const f = fixture({ hidden: true }); await assert.rejects(api.readProjectWorkbench({ projectId: 'p1' })); assert.equal(f.calls.length, 1);
  for (const input of [{ projectId: "p1' or 1=1" }, { projectId: 'p1', userId: 'other' }, null]) await assert.rejects(api.readProjectWorkbench(input));
  const denied = fixture(); denied.port.denied = true; await assert.rejects(api.readProjectWorkbench({ projectId: 'p1' })); assert.equal(denied.calls.length, 0);
});
test('FIT-PW-001 未提供工时与换算率不补零、不按日期估算', async () => {
  const f = fixture({ mutate: (q, rows) => q.objectType === 'ProjectSchedule' ? [{ ...rows[0], tasks: [{ ...task, workingHoursEffective: null }] }] : rows });
  f.root.convRateD2h = null;
  const result = await api.readProjectWorkbench({ projectId: 'p1' });
  assert.equal(result.tasks.data[0].plannedHours, null); assert.equal(result.tasks.data[0].effectiveHours, null);
});
test('FIT-PW-001 财务按项目、有效父单和原币分别保留，失效或错项目来源不可用', async () => {
  const f = fixture({ mutate: (q, rows) => {
    if (q.objectType === 'ArContract') return [
      { id: 'cny-contract', projectId: 'p1', billStatus: 'BillStatus.effective', originAmount: 100, currency: { code: 'CNY' } },
      { id: 'usd-contract', projectId: 'p1', billStatus: 'BillStatus.effective', originAmount: 80, currency: { code: 'USD' } },
    ];
    if (q.objectType === 'ReceiptItem') return [{ id: 'receipt1', projectId: 'p2', originRcAmount: 10, rcCurrency: { code: 'CNY' }, receipt: { id: 'doc1', billStatus: 'BillStatus.effective' } }];
    if (q.objectType === 'TimesheetLine') return [{ id: 'line1', projectId: 'p1', workCost: 8, timesheet: { id: 'sheet1', billStatus: 'BillStatus.draft', currency: { code: 'CNY' } } }];
    return rows;
  } });
  const value = await finance.readProjectFinance({ projectId: 'p1' });
  assert.equal(value.projectId, 'p1'); assert.deepEqual(value.sources.contract.data.map(x => [x.amount, x.currency]), [[100, 'CNY'], [80, 'USD']]);
  assert.equal(value.sources.receipt.status, 'unavailable'); assert.equal(value.sources.labor.status, 'unavailable');
  assert.ok(f.calls.every(call => call.path === '/erx/api/v1/graphql' && call.variables?.projectId === 'p1'));
  assert.equal('profit' in value, false);
});
test('FIT-PW-001 分页重复行、变化总数和中途空页不交付截断汇报', async () => {
  for (const mode of ['duplicate', 'count', 'empty']) {
    fixture({ request: async (_path, q, root) => {
      if (q.fields.some(f => f.fieldName === 'progress')) return { data: { list: q.firstResult && mode === 'empty' ? [] : [{ id: 'p1', progressCount: 0, progress: [] }], page: { count: q.firstResult && mode === 'count' ? 3 : 2 } } };
      return { data: { list: q.fields.includes('stagesCount') ? [root] : [], page: { count: q.fields.includes('stagesCount') ? 1 : 0 } } };
    } });
    const value = await api.readProjectWorkbench({ projectId: 'p1' }); assert.equal(value.reports.status, 'unavailable', mode);
  }
});
test('FIT-PW-001 未知执行状态不凭日期判定未完成；跨阶段与冲突任务拒绝', async () => {
  const f = fixture(); f.root.stages[0].statusId = 'NewStatus.unknown';
  assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).project.stages.data[0].done, null);
  fixture({ mutate: (q, rows) => q.objectType === 'ProjectSchedule' ? [{ ...rows[0], tasks: [{ ...task, projectStageId: 'other-stage' }] }] : rows });
  assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).tasks.status, 'unavailable');
  fixture({ mutate: (q, rows) => q.objectType === 'WorkTask' ? [{ ...task, billStatus: 'BillStatus.effective', workingHoursEffective: 99 }] : rows });
  assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).tasks.status, 'unavailable');
});

test('P0-PD-002 派生视图计数与列表冲突时，独立分页结果核实完整来源，不直接信任子表', async () => {
  const f = fixture({ mutate: (q, rows) => {
    const report = { id: 'r1', projectId: 'p1', projectStageId: 's1', businessDate: '2026-10-14', description: '真实进展' };
    if (q.objectType === 'ProjectProgressView') return [report];
    if (q.fields.some(field => field.fieldName === 'progress')) return [{ id: 'p1', progressCount: 0, progress: [report] }];
    return rows;
  } });
  const value = await api.readProjectWorkbench({ projectId: 'p1' });
  assert.equal(value.reports.status, 'ready'); assert.equal(value.reports.data[0].text, '真实进展');
  assert.ok(f.calls.some(q => q.objectType === 'ProjectProgressView' && q.criteriaStr === 'projectId = :projectId' && q.variables?.projectId === 'p1'));
  assert.ok(f.calls.every(q => q.path === '/erx/api/v1/graphql'));
});
test('P0-PD-002 独立视图无权限、漏行或包含其他项目时，不恢复为零或完整来源', async () => {
  for (const mode of ['denied', 'empty', 'foreign']) {
    fixture({ mutate: (q, rows) => {
      const report = { id: 'r1', projectId: 'p1', description: '已有记录' };
      if (q.fields.some(field => field.fieldName === 'progress')) return [{ id: 'p1', progressCount: 0, progress: [report] }];
      if (q.objectType === 'ProjectProgressView') {
        if (mode === 'denied') throw new Error('qiqi_object_access_denied');
        return mode === 'empty' ? [] : [{ ...report, projectId: 'p2' }];
      }
      return rows;
    } });
    assert.equal((await api.readProjectWorkbench({ projectId: 'p1' })).reports.status, 'unavailable', mode);
  }
});
