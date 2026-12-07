import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fixture, project, wrapFixtureClient } from './helpers/project-workbench-fixture.mjs';
import { compileQiqiErpSelection, queryQiqiErpList } from './helpers/runtime-sdk.mjs';

async function action(key) {
  const built = await build({ entryPoints: [`src/app/actions/${key}.tools.ts`], bundle: true, write: false, format: 'cjs', platform: 'neutral', plugins: [{ name: 'identity-link-ports', setup(p) {
    p.onResolve({ filter: /\/(erp-api|business-view)\.js$|^@77-zhike\/app-sdk\/server$/ }, a => ({ path: a.path.split('/').at(-1), external: true }));
  } }] });
  const module = { exports: {} };
  const ports = {
    server: { defineTool: x => x, compileQiqiErpSelection, queryQiqiErpList },
    'erp-api.js': { createCurrentUserErp: async () => { if (globalThis.projectReadTest.denied) throw Error('permission_denied'); return wrapFixtureClient(globalThis.projectReadTest.request); } },
    'business-view.js': { readCustomerBusinessCacheScope: async id => { assert.equal(id, 'a1'); return { customerId: 'c1', identity:[globalThis.projectReadTest.linkRevision??1], verify: async () => { if (globalThis.projectReadTest.linkDenied) throw Error('customer_cache_not_visible'); } }; } },
  };
  new Function('require', 'module', 'exports', built.outputFiles[0].text)(name => { assert.ok(ports[name], name); return ports[name]; }, module, module.exports);
  return module.exports.default;
}
const analysis = await action('project-analysis'), evidence = await action('project-evidence');
test('独立项目分析与依据直接走实际 Reader/计算，不依赖 Agent/页面/场景激活', async () => {
  const f = fixture();
  const result = await analysis.execute({ query: '项目甲', view: 'effort', subject: { object: 'accounts', recordId: 'a1' } });
  assert.equal(result.status, 'ready'); assert.deepEqual(result.analysis.metrics.map(m => m.value), [24, 28, 4]);
  assert.equal(result.analysis.presentation, 'evidence');
  assert.ok(f.calls.filter(c => c.fields.includes('customerId')).every(c => c.variables?.customerId === 'c1' || c.variables?.scopedCustomerId === 'c1'));
  const read = await evidence.execute({ projectId: 'p1' });
  assert.equal(read.status, 'ready'); assert.equal(read.evidence.audience, 'internal');
  assert.equal(read.evidence.stage, 'all'); assert.equal(read.evidence.period, '7d');
  assert.ok(read.evidence.sources.some(s => s.id === 'project'));
  assert.ok(f.calls.every(c => c.path === '/erx/api/v1/graphql'));
});
test('当前客户Link和真实归属在定位及随后根读取重验；撤权不交付历史事实', async () => {
  const f = fixture(); f.root.customerId = 'c2';
  await assert.rejects(analysis.execute({ projectId: 'p1', subject: { object: 'accounts', recordId: 'a1' } }), /customer_mismatch/);
  fixture().port.linkDenied = true;
  await assert.rejects(evidence.execute({ projectId: 'p1', subject: { object: 'accounts', recordId: 'a1' } }), /not_visible/);
  fixture().port.denied = true;
  await assert.rejects(analysis.execute({ projectId: 'p1' }), /permission_denied/);
  fixture({ mutate(q, rows) { if (q.fields.includes('stagesCount')) rows[0].customerId = 'c2'; return rows; } });
  await assert.rejects(evidence.execute({ projectId: 'p1', subject: { object: 'accounts', recordId: 'a1' } }), /customer_mismatch/);
  for(const tool of [analysis,evidence]) {
    fixture({ mutate(q, rows) { if(q.fields.includes('stagesCount'))globalThis.projectReadTest.linkRevision=2;return rows;} });
    await assert.rejects(tool.execute({projectId:'p1',subject:{object:'accounts',recordId:'a1'}}),/customer_scope_changed/);
  }
});
test('完整有界分页定位发现后页同名，不取任何未确认项目明细', async () => {
  const calls = [];
  fixture({ request: async (_path, q) => {
    calls.push(q); assert.deepEqual(q.fields, ['id', 'code', 'name', 'customerId']);
    const all = Array.from({ length: 101 }, (_, i) => ({ ...project, id: `p${i}`, code: `P${i}`, name: i === 0 || i === 100 ? '同名' : '其他' }));
    return { data: { list: all.slice(q.firstResult, q.firstResult + q.maxResult), page: { count: all.length } } };
  } });
  const result = await analysis.execute({ query: '同名' });
  assert.equal(result.status, 'needs-selection'); assert.equal(result.candidates.length, 2);
  assert.deepEqual(calls.map(q => q.firstResult), [0, 100]);
});
test('项目定位分页不完整不得伪称唯一；未知值不转换为零', async () => {
  fixture({ request: async (_p, q) => ({ data: { list: q.firstResult ? [] : [project], page: { count: 2 } } }) });
  await assert.rejects(analysis.execute({ query: '项目甲' }), /page_incomplete/);
  fixture({ mutate(q, list) { if (q.fields.includes('stagesCount')) list[0].stages[0].workingHoursEffective = null; return list; } });
  const r = await analysis.execute({ projectId: 'p1', view: 'effort' });
  assert.equal(r.analysis.metrics[1].value, undefined); assert.equal(r.analysis.unknownCount, 1);
});
test('独立项目依据按需读财务/工时/变更；预算失败保留合同和收款事实，累计范围准确归一',async()=>{
  const setup=()=>fixture({request:async(_path,q)=>{
    let rows=[];const money={currency:{code:'CNY'}};
    if(q.objectType==='Project')rows=q.fields.some(f=>f.fieldName==='progress')?[{id:'p1',progressCount:0,progress:[]}]:q.fields.some(f=>f.fieldName==='deliverables')?[{id:'p1',deliverablesCount:0,deliverables:[]}]:[structuredClone(project)];
    if(q.objectType==='ProjectSchedule'&&q.criteriaStr.includes('isChangeBill = true'))rows=[{id:'ch1',projectId:'p1',billStatus:'BillStatus.effective',isChangeBill:true,baseBillId:'sch1',changeVersion:2,tasksCount:3}];
    if(q.objectType==='ArContract')rows=q.fields.some(f=>f.fieldName==='arContractSettlementItems')?[{id:'co1',projectId:'p1',billStatus:'BillStatus.effective',...money,arContractSettlementItemsCount:1,arContractSettlementItems:[{id:'plan1',arContractId:'co1',projectId:'p1',settlementDate:'2026-10-01',originAmount:100,originReceiptAmount:40}]}]:[{id:'co1',projectId:'p1',billStatus:'BillStatus.effective',code:'C1',originAmount:100,...money}];
    if(q.objectType==='TimesheetLine')rows=[{id:'line1',projectId:'p1',projectTaskId:'t1',hours:8,workCost:400,dateFrom:'2026-10-01',dateThru:'2026-10-02',timesheet:{id:'sheet1',code:'TS1',billStatus:'BillStatus.effective',...money}}];
    if(q.objectType==='BudgetPlan')throw Error('permission_denied');
    return{data:{list:rows,page:{count:rows.length}}};
  }});
  const f=setup();const {evidence:r}=await evidence.execute({query:'项目甲',section:'finance',stage:'s1',period:'7d'});
  assert.equal(r.stage,'all');assert.equal(r.period,'all');assert.equal(r.researchCoverage.finance,'partial');
  const summaries=Object.fromEntries(r.researchSummary.map(s=>[s.source,s]));
  assert.equal(summaries.budget.status,'unavailable');assert.deepEqual(summaries.contract.amounts,[{currency:'CNY',value:100}]);assert.equal(summaries.receipt.recordCount,0);
  assert.ok(f.calls.length<=30);assert.ok(!f.calls.some(c=>c.criteriaStr.includes('isChangeBill = true')));
  setup();const hours=await evidence.execute({projectId:'p1',section:'timesheets'});assert.equal(hours.evidence.researchSummary.find(s=>s.source==='timesheets').hours,8);
  setup();const changes=await evidence.execute({projectId:'p1',section:'changes'});assert.ok(changes.evidence.sources.some(s=>s.id==='change:ch1'));
});
test('结果按UTF8字节有界，过大的中文依据不截断成伪完整结果或交给主模型',async()=>{
  fixture({mutate(q,rows){if(q.fields.includes('stagesCount')){rows[0].stagesCount=20;rows[0].stages=Array.from({length:20},(_,i)=>({...project.stages[0],id:`s${i+1}`,name:'阶段名称'.repeat(75),outcome:'原始说明'.repeat(500)}));}return rows;}});
  await assert.rejects(analysis.execute({projectId:'p1',view:'effort'}),/app_action_result_too_large/);
});
