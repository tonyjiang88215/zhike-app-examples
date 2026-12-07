import test from 'node:test';
import assert from 'node:assert/strict';
import {projectService, fixture, project} from './helpers/project-workbench-fixture.mjs';
const tool=(await projectService('src/app/agents/project-assistant/read-project.tools.ts')).default;
const customer=(await projectService('src/app/agents/project-customer-assistant/read-project.tools.ts')).default;
const scope={projectId:'p1',stage:'all',period:'all'};
function setup(change=()=>{}) {return fixture({request:async(_path,q)=>{
 let rows=[];const money={currency:{code:'CNY'}};
 if(q.objectType==='Project')rows=q.fields.some(f=>f.fieldName==='progress')?[{id:'p1',progressCount:0,progress:[]}]:q.fields.some(f=>f.fieldName==='deliverables')?[{id:'p1',deliverablesCount:0,deliverables:[]}]:[structuredClone(project)];
 if(q.objectType==='ProjectSchedule')rows=q.criteriaStr.includes('isChangeBill = true')?[{id:'ch1',projectId:'p1',billStatus:'BillStatus.effective',isChangeBill:true,baseBillId:'sch1',changeVersion:2,tasksCount:3}]:[];
 if(q.objectType==='TimesheetLine')rows=[0,1].map(i=>({id:`line${i}`,projectId:'p1',projectTaskId:'t1',indvRoleId:'u1',indvRoleTypeId:'User',hours:i?0:8,days:1,workCost:i?0:400,dateFrom:'2026-10-01',dateThru:'2026-10-02',timesheet:{id:'sheet1',code:'TS1',billStatus:'BillStatus.effective',...money}}));
 if(q.objectType==='ArContract')rows=q.fields.some(f=>f.fieldName==='arContractSettlementItems')?[{id:'co1',projectId:'p1',billStatus:'BillStatus.effective',...money,arContractSettlementItemsCount:1,arContractSettlementItems:[{id:'plan1',arContractId:'co1',projectId:'p1',settlementDate:'2026-10-01',originAmount:100,originReceiptAmount:40}]}]:[{id:'co1',projectId:'p1',billStatus:'BillStatus.effective',code:'C1',originAmount:100,...money}];
 if(q.objectType==='InvoiceItem')rows=[{id:'iv1',projectId:'p1',originAmount:80,...money,invoice:{id:'inv1',code:'INV1',billStatus:'BillStatus.effective',businessDate:'2026-10-01',...money}}];
 rows=change(q,rows)??rows;return{data:{list:rows,page:{count:rows.length}}};
 }});}
test('FIT-PWAI-001 多页经营明细同时交付完整项目汇总，局部不可读不扩散到其他来源',async()=>{
 setup((q,r)=>{
  if(q.objectType==='TimesheetLine')return Array.from({length:26},(_,i)=>({...r[0],id:`line${i}`,timesheet:{...r[0].timesheet,id:`sheet${Math.floor(i/2)}`},hours:2}));
  if(q.objectType==='BudgetPlan')throw new Error('permission_denied');
  return r;
 });
 const hours=await tool.execute({...scope,section:'timesheets'});
 assert.equal(hours.sources.length,12);assert.equal(hours.nextOffset,12);
 const h=hours.researchSummary.find(s=>s.source==='timesheets');
 assert.equal(h.scope,'project');assert.equal(h.status,'ready');assert.equal(h.recordCount,26);assert.equal(h.documentCount,13);assert.equal(h.hours,52);assert.equal(h.unknownCount,0);
 const finance=await tool.execute({...scope,section:'finance'});
 assert.equal(finance.researchCoverage.finance,'partial');
 const bySource=Object.fromEntries(finance.researchSummary.map(s=>[s.source,s]));
 assert.equal(bySource.budget.status,'unavailable');
 assert.equal(bySource.contract.status,'ready');assert.deepEqual(bySource.contract.amounts,[{currency:'CNY',value:100}]);
 assert.equal(bySource.receipt.status,'ready');assert.equal(bySource.receipt.recordCount,0);
 assert.equal(bySource.labor.recordCount,26);assert.deepEqual(bySource.labor.amounts,[{currency:'CNY',value:10400}]);
});

test('FIT-PWAI-001 完整登记工时未知不补零，已知小计与完整总额分开',async()=>{
 setup((q,r)=>q.objectType==='TimesheetLine'?r.map((x,i)=>({...x,hours:i?null:8})):r);
 const r=await tool.execute({...scope,section:'timesheets'});
 const h=r.researchSummary.find(s=>s.source==='timesheets');
 assert.equal(h.knownHours,8);assert.equal(h.unknownCount,1);assert.equal(h.hours,undefined);
});
test('FIT-PWAI-001 未来登记仍属登记合计，完整汇总保留未来行数',async()=>{
 setup((q,r)=>q.objectType==='TimesheetLine'?r.map(x=>({...x,dateFrom:'2999-01-01',dateThru:'2999-01-02'})):r);
 const r=await tool.execute({...scope,section:'timesheets'}),h=r.researchSummary.find(s=>s.source==='timesheets');
 assert.equal(h.hours,8);assert.equal(h.futureCount,2);
});
test('FIT-PWAI-001 全部财务来源失败才为不可读，不生成零金额或成功汇总',async()=>{
 setup((q,r)=>{
  if(!['Project','ProjectSchedule','WorkTask'].includes(q.objectType))throw new Error('permission_denied');
  return r;
 });
 const r=await tool.execute({...scope,section:'finance'});
 assert.equal(r.researchCoverage.finance,'unavailable');assert.equal(r.researchSummary.length,11);
 assert.ok(r.researchSummary.every(s=>s.status==='unavailable'&&s.recordCount===undefined&&s.amounts===undefined));
});
test('实际工具读取变更/工时/财务概要，行数不冒充单据数，保留0与项目累计边界',async()=>{
 const f=setup();const r=await tool.execute({...scope,section:'overview'});
 assert.equal(r.section,'overview');assert.equal(r.researchCoverage.changes,'ready');assert.equal(r.researchCoverage.timesheets,'ready');
 assert.ok(r.sources.some(s=>s.id==='research:timesheets'&&s.text.includes('1张')&&s.text.includes('2行')&&s.text.includes('8小时')));
 assert.ok(r.sources.some(s=>s.id==='research:changes'&&s.text.includes('1')));assert.ok(r.scopeNotes.length);
 const hours=await tool.execute({...scope,section:'timesheets'});assert.ok(hours.sources.some(s=>s.id==='timesheet:line1'&&s.text.includes('工时：0')));
 assert.ok(f.calls.every(c=>c.path==='/erx/api/v1/graphql'));assert.ok(f.calls.some(c=>c.criteriaStr.includes('isChangeBill = true')));
});
test('来源局部失效不伪造零；外项目子行、父单据失效和客户用途拒绝',async()=>{
 setup((q,r)=>q.objectType==='ProjectSchedule'&&q.criteriaStr.includes('isChangeBill = true')?r.map(x=>({...x,projectId:'p2'})):r);
 const partial=await tool.execute({...scope,section:'overview'});assert.equal(partial.researchCoverage.changes,'unavailable');assert.equal(partial.researchCoverage.timesheets,'ready');
 setup((q,r)=>q.objectType==='TimesheetLine'?r.map(x=>({...x,timesheet:{...x.timesheet,billStatus:'BillStatus.draft'}})):r);
 assert.equal((await tool.execute({...scope,section:'timesheets'})).researchCoverage.timesheets,'unavailable');
 setup();await assert.rejects(customer.execute({...scope,section:'overview'}),/project_input_invalid|project_ai_section/);
 await assert.rejects(tool.execute({...scope,section:'finance',sourceIds:['invoice:foreign']}),/project_ai_source/);
 await assert.rejects(tool.execute({...scope,section:'finance',stage:'foreign'}),/project_ai_stage|project_research/);
});
test('财务逐币种逐来源保留，合同计划子表缺行或错项目不可用',async()=>{
 setup();const r=await tool.execute({...scope,section:'finance'});
 assert.ok(r.sources.some(s=>s.id==='invoice:iv1'&&s.text.includes('80')));assert.ok(r.sources.some(s=>s.id==='receiptplan:plan1'&&s.text.includes('100')&&s.text.includes('40')));
 setup((q,r)=>q.objectType==='ArContract'&&q.fields.some(f=>f.fieldName==='arContractSettlementItems')?r.map(x=>({...x,arContractSettlementItems:[]})):r);
 const bad=await tool.execute({...scope,section:'finance'});assert.ok(bad.scopeNotes.some(x=>x.includes('收款计划')&&x.includes('不可读')));
 const f=setup();f.port.denied=true;await assert.rejects(tool.execute({...scope,section:'overview'}),/permission_denied/);
});
test('经营来源分页及JSON定位保持边界，未知工时不补0，币种不混加',async()=>{
 setup((q,r)=>q.objectType==='ProjectSchedule'&&q.criteriaStr.includes('isChangeBill = true')?Array.from({length:14},(_,i)=>({...r[0],id:`ch${i}`})):r);
 const a=await tool.execute({...scope,section:'changes'}),b=await tool.execute({...scope,section:'changes',offset:a.nextOffset});
 assert.equal(a.nextOffset,12);assert.equal(a.totalSources,15);assert.equal(new Set([...a.sources,...b.sources].map(s=>s.id)).size,15);
 const selected=await tool.execute({...scope,section:'changes',sourceIds:'["change:ch13"]'});assert.deepEqual(selected.sources.map(s=>s.id),['change:ch13']);
 setup((q,r)=>q.objectType==='TimesheetLine'?r.map((x,i)=>({...x,hours:i?null:8})):q.objectType==='ArContract'&&!q.fields.some(f=>f.fieldName==='arContractSettlementItems')?[...r,{...r[0],id:'usd',currency:{code:'USD'},originAmount:20}]:r);
 const v=await tool.execute({...scope,section:'overview'});
 assert.ok(v.sources.find(s=>s.id==='research:timesheets').text.includes('完整合计未知'));
 const finance=v.sources.find(s=>s.id==='research:finance').text;assert.ok(finance.includes('100 CNY'));assert.ok(finance.includes('20 USD'));assert.equal(finance.includes('120 CNY'),false);
});
test('自然继承有效页面阶段时明确归一为整个项目，非法阶段仍拒绝',async()=>{
 setup();const r=await tool.execute({...scope,stage:'s1',period:'7d',section:'timesheets'});
 assert.equal(r.stage,'all');assert.equal(r.period,'all');assert.ok(r.scopeNotes.some(n=>n.includes('整个项目')&&n.includes('累计')));
 await assert.rejects(tool.execute({...scope,stage:'p2-stage',section:'timesheets'}),/project_ai_stage/);
});
test('错项目收款计划与畸形变更版本隔离，其他来源仍可用',async()=>{
 setup((q,r)=>q.objectType==='ArContract'&&q.fields.some(f=>f.fieldName==='arContractSettlementItems')?r.map(x=>({...x,arContractSettlementItems:x.arContractSettlementItems.map(y=>({...y,projectId:'p2'}))})):q.objectType==='ProjectSchedule'&&q.criteriaStr.includes('isChangeBill = true')?r.map(x=>({...x,changeVersion:{wrong:2}})):r);
 const r=await tool.execute({...scope,section:'overview'});
 assert.equal(r.researchCoverage.changes,'unavailable');assert.equal(r.researchCoverage.finance,'partial');assert.equal(r.researchCoverage.timesheets,'ready');
 assert.ok(r.scopeNotes.some(x=>x.includes('收款计划')&&x.includes('不可读')));
});
test('复合读取跨执行/工时/财务共享30页预算，不会每个来源重新放大额度',async()=>{
 const f=setup(),original=f.port.request;
 f.port.request=async(path,q)=>{
  if(q.objectType==='TimesheetLine'){
   f.calls.push({path,...q});const rows=Array.from({length:Math.min(100,1000-q.firstResult)},(_,i)=>({id:`line-${q.firstResult+i}`,projectId:'p1',hours:1,workCost:2,dateFrom:'2026-10-01',dateThru:'2026-10-01',timesheet:{id:'sheet1',billStatus:'BillStatus.effective',currency:{code:'CNY'}}}));
   return{data:{list:rows,page:{count:1000}}};
  }
  return original(path,q);
 };
 const r=await tool.execute({...scope,section:'overview'});
 assert.ok(f.calls.length<=30);assert.equal(f.port.identities,1);assert.equal(r.researchCoverage.timesheets,'ready');assert.equal(r.researchCoverage.finance,'partial');
});
