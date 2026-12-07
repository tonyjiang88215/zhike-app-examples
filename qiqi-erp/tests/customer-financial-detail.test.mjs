import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { buildFinancialDetail } from '../src/server/customer-financial-data.ts';
import {laborFixture} from './helpers/customer-labor-fixture.mjs';
import {conferenceFixture} from './helpers/conference-labor-fixture.mjs';
const c = { id: 'currency-a', code: 'CNY' };
const parent = extra => ({ id: 'document-a', billStatus: 'BillStatus.effective', currency: c, ...extra });
const ready = rows => ({ status: 'ready', rows });
const fixture = () => ({ sources: Object.fromEntries(['income','invoice','receipt','ledger','projects','projectContracts','projectIncome','reimburse','payable','corporate','allocation','allocationOut','labor','budget','budgetModels'].map(k=>[k,ready([])])),
  recordId:'account-a',customerId:'customer-a',asOf:'2026-10-12T08:00:00Z' });
const project = (id='project-a',customerId='customer-a') => ({id,name:id,billTypeId:null,customerId,progressRate:.5});
const income = (id,p,customerId='customer-a',amount=100) => ({id,projectId:p,currency:c,originAmountWithoutTax:amount,revenueConfirmation:parent({customerId})});
const labor = (p,hours=8,workCost=20) => ({id:'labor-a',projectId:p,hours,workCost,timesheet:parent()});

test('全客户收入保留无项目明细；无合同直属项目、真实工时、币种分开，项目不反推客户全部收入',()=>{
 const f=fixture();f.sources.projects=ready([project(),project('project-without-contract')]);
 f.sources.income=ready([income('rev-a','project-a'),income('rev-b',null,'customer-a',50),{...income('rev-usd',null,'customer-a',10),currency:{code:'USD'}}]);
 f.sources.projectIncome=ready([income('rev-a','project-a')]);f.sources.projectContracts=ready([{id:'contract-a',projectId:'project-a',customerId:'customer-a',billStatus:'BillStatus.effective'}]);
 f.sources.labor=ready([labor('project-without-contract')]);
 const d=buildFinancialDetail(f);assert.equal(d.projects.length,2);assert.equal(d.unassignedIncomeCount,2);assert.equal(d.currencies.find(x=>x.currencyCode==='CNY').income,150);assert.equal(d.currencies.find(x=>x.currencyCode==='USD').income,10);
 assert.equal(d.projects.find(x=>x.id==='project-without-contract').currencies[0].investment,20);assert.equal(d.costComplete,false);
});

test('共享项目依据其他客户合同与收入识别；项目工时不自动分摊为客户成本',()=>{
 const f=fixture();f.sources.projects=ready([project('shared',null)]);f.sources.projectContracts=ready([{id:'c-a',projectId:'shared',customerId:'customer-a',billStatus:'BillStatus.effective'},{id:'c-b',projectId:'shared',customerId:'customer-b',billStatus:'BillStatus.effective'}]);
 f.sources.labor=ready([labor('shared')]);const d=buildFinancialDetail(f);assert.equal(d.sharedCount,1);assert.equal(d.projects[0].shared,true);assert.equal(d.projects[0].customerCount,2);assert.equal(d.projects[0].currencies[0].investment,20);assert.ok(!Object.hasOwn(d,'customerProfit'));
});

test('分摊从原成本扣除后计入目的项目，同项目分摊及流入/流出重复返回不双算',()=>{
 const f=fixture();f.sources.projects=ready([project(),project('project-b')]);
 f.sources.reimburse=ready([{id:'cost-a',projectId:'project-a',currency:c,originDeductedAmount:100,reimburse:parent()}]);
 const allocation=(id,target,amount)=>({id,projectId:target,currency:c,originAmountWithoutTax:amount,srcItemObjectType:'ReimburseItem',srcItemObjectId:'cost-a',allocation:parent()});
 f.sources.allocation=ready([allocation('alloc-same','project-a',10),allocation('alloc-b','project-b',30)]);f.sources.allocationOut=ready([...f.sources.allocation.rows,allocation('alloc-out','outside-project',20)]);
 const d=buildFinancialDetail(f);const a=d.projects.find(p=>p.id==='project-a').currencies[0],b=d.projects.find(p=>p.id==='project-b').currencies[0];assert.equal(a.reimburse,40);assert.equal(a.allocation,10);assert.equal(a.investment,50);assert.equal(b.investment,30);
 f.sources.allocation.rows[1].currency={code:'USD'};assert.throws(()=>buildFinancialDetail(f),/allocation_currency_invalid/);
});

test('华能真实口径：收入147827.59，分摊3500和工时86400，显示已归集投入89900，不冒充ERP净利润',()=>{
 const f=fixture();f.sources.projects=ready([project('huaneng',null)]);f.sources.income=ready([income('rev-h','huaneng','customer-a',147827.59)]);f.sources.projectIncome=f.sources.income;
 f.sources.projectContracts=ready([{id:'h-contract',projectId:'huaneng',customerId:'customer-a',billStatus:'BillStatus.effective'}]);f.sources.labor=ready([labor('huaneng',104,86400)]);
 f.sources.allocation=ready([{id:'alloc-h',projectId:'huaneng',currency:c,originAmountWithoutTax:3500,srcItemObjectType:'ReimburseItem',srcItemObjectId:'unassigned-cost',allocation:parent()}]);
 const d=buildFinancialDetail(f);assert.equal(d.projects[0].currencies[0].investment,89900);assert.equal(d.sharedCount,0);assert.equal(d.costComplete,false);
});

test('混入其他客户、项目、草稿或缺失金额不能形成成功合计；失权来源不改写成已读取零',()=>{
 let f=fixture();f.sources.income=ready([income('wrong',null,'customer-other')]);assert.throws(()=>buildFinancialDetail(f),/scope_mismatch/);
 f=fixture();f.sources.projects=ready([project()]);f.sources.labor=ready([labor('outside')]);assert.throws(()=>buildFinancialDetail(f),/project_scope_invalid/);
 f=fixture();f.sources.income=ready([{...income('draft',null),revenueConfirmation:parent({customerId:'customer-a',billStatus:'BillStatus.draft'})}]);assert.throws(()=>buildFinancialDetail(f),/status_invalid/);
 f=fixture();f.sources.income=ready([{...income('missing',null),originAmountWithoutTax:null}]);assert.throws(()=>buildFinancialDetail(f),/amount_missing/);
 f=fixture();f.sources.reimburse={status:'unavailable',code:'qiqi_http_403'};const d=buildFinancialDetail(f);assert.equal(d.sources.reimburse.status,'unavailable');assert.equal(d.costComplete,false);
});

const graphqlMockPath = JSON.stringify(resolve('tests/helpers/graphql-mock.mjs'));
const bundle=await build({entryPoints:['src/server/functions/read-customer-financial-detail.server.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'financial-ports',setup(p){
 p.onResolve({filter:/customer-business-cache\.js$/},()=>({path:'cache',namespace:'ports'}));
 p.onResolve({filter:/business-view\.js$/},()=>({path:'business',namespace:'ports'}));p.onResolve({filter:/erp-api\.js$/},()=>({path:'erp',namespace:'ports'}));
 p.onLoad({filter:/.*/,namespace:'ports'},a=>({resolveDir: process.cwd(),contents:a.path==='cache'?'export const cachedCustomer=(_kind,_input,load)=>load();':a.path==='business'?'import { parseGraphqlListQuery } from '+graphqlMockPath+'; const wrapClient = fn => ({ async graphql(body) { const args = parseGraphqlListQuery(body); const res = await fn("/erx/api/v1/graphql", args); if (res && res.rows !== undefined) return res; return { rows: res?.data?.list ?? [], total: { count: res?.data?.page?.count ?? res?.data?.list?.length ?? 0 } }; } }); export const readCustomerBusinessContext = async id => { const business=await globalThis.financialPorts.read(id); return {business,erp:business.dataVisibility==="not-visible"?null:wrapClient(await globalThis.financialPorts.erp())}; };':'import { parseGraphqlListQuery } from '+graphqlMockPath+'; export const createCurrentUserErp = async () => { const fn = await globalThis.financialPorts.erp(); return { async graphql(body) { const args = parseGraphqlListQuery(body); const res = await fn("/erx/api/v1/graphql", args); if (res && res.rows !== undefined) return res; return { rows: res?.data?.list ?? [], total: { count: res?.data?.page?.count ?? res?.data?.list?.length ?? 0 } }; } }; };'}));
}}]});const {default:readFinancial}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('CO-VIS-006 真实financial入口读取任务资源/当前人员职级和实际工时，既有实际成本不回算，失权不生成零预测',async()=>{
 const f=laborFixture(),calls=[],p={...project('p1'),...f.sources.laborProfiles.rows[0],workCalendarId:'cal',stagesCount:0,stages:[]};let denyRank=false,denyCalendar=false;
 for(const t of f.sources.tasks.rows[0].tasks)for(const a of t.assignments)a.scheduledDuration=0;
 const calendarRules=[{id:'week',calendarId:'cal',isBasic:true,startDate:null,endDate:null,rruleExpr:'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',hours:8,priority:0,workdayTypeId:'WorkDayType_WorkDay'},
   {id:'off',calendarId:'cal',isBasic:true,startDate:null,endDate:null,rruleExpr:'FREQ=WEEKLY;INTERVAL=1;BYDAY=SU,SA',hours:0,priority:0,workdayTypeId:'WorkDayType_DayOff'}];
 const response=rows=>({data:{list:rows,page:{count:rows.length}}});
 globalThis.financialPorts={read:async()=>({recordId:'account-a',erpCustomerId:'customer-a',dataVisibility:'visible',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]}),erp:async()=>async(path,args)=>{
  calls.push({path,args});assert.equal(path,'/erx/api/v1/graphql');
  if(args.objectType==='Rank'&&denyRank)throw new Error('qiqi_object_access_denied');
  if(args.objectType==='WorkCalendarItem'&&denyCalendar)throw new Error('qiqi_object_access_denied');
  if(args.objectType==='WorkCalendar')return response([{id:'cal',disabledTime:null}]);
  if(args.objectType==='WorkCalendarItem')return response(calendarRules);
  if(args.objectType==='Project')return response([p]);
  if(args.objectType==='ProjectSchedule')return response(f.sources.tasks.rows);
  if(args.objectType==='WorkTask')return response([]);
  if(args.objectType==='TimesheetLine')return response(f.sources.laborActual.rows);
  if(args.objectType==='User')return response(f.sources.laborUsers.rows);
  if(args.objectType==='Rank')return response(f.sources.laborRanks.rows);
  if(args.objectType==='ReimburseItem')return response([{id:'actual-cost',projectId:'p1',originDeductedAmount:14000,currency:c,reimburse:parent()}]);
  return response([]);
 }};
 try{
  const d=await readFinancial({object:'accounts',recordId:'account-a'});
  assert.equal(d.projects[0].currencies[0].investment,70000);assert.equal(d.forward.forecast.remainingLaborCost,78400);assert.equal(d.forward.forecast.futureHours,120);
  assert.equal(d.costComplete,false);assert.equal(d.forward.forecast.surplus,null);assert.equal(d.businessSnapshot.recordId,'account-a');assert.equal(calls.filter(x=>x.args.objectType==='TimesheetLine').length,1,'四页实际工时复用同次授权结果');
  assert.equal(calls.filter(x=>x.args.objectType==='Project').length,2,'项目归属读取和完整详情各一次，阶段/团队不能再单独查询');
  assert.equal(calls.find(x=>x.args.objectType==='WorkCalendarItem').args.maxResult,250);
  assert.ok(calls.find(x=>x.args.objectType==='User').args.variables.userIds.includes('manager'));assert.ok(calls.find(x=>x.args.objectType==='Rank').args.variables.rankIds.includes('rank-e'));assert.ok(!calls.some(x=>x.args.objectType==='ResourcePlan'));
  denyRank=true;const denied=await readFinancial({object:'accounts',recordId:'account-a'});
  assert.equal(denied.forward.forecast.remainingLaborCost,null);assert.equal(denied.projects[0].currencies[0].investment,70000);assert.equal(denied.status,'ready');
  denyRank=false;denyCalendar=true;const missingCalendar=await readFinancial({object:'accounts',recordId:'account-a'});
  assert.equal(missingCalendar.forward.forecast.remainingLaborCost,null);assert.equal(missingCalendar.projects[0].currencies[0].investment,70000);
 }finally{delete globalThis.financialPorts;}
});

test('真实入口复验权限、非法输入和不可见客户不启动ERP查询；没有管理员回退',async()=>{
 let calls=0;globalThis.financialPorts={read:async()=>{throw new Error('record_not_found')},erp:async()=>{calls++;throw new Error('must-not-query')}};
 try{
 await assert.rejects(readFinancial({object:'accounts',recordId:'account-a'}),/record_not_found/);
 await assert.rejects(readFinancial({object:'accounts',recordId:"bad' or 1=1"}),/financial_id_invalid/);
 globalThis.financialPorts.read=async()=>({recordId:'account-a',dataVisibility:'not-visible'});assert.equal((await readFinancial({object:'accounts',recordId:'account-a'})).status,'not-visible');assert.equal(calls,0);
 }finally{delete globalThis.financialPorts;}
});

test('真实入口分页缺口和外国客户直属项目拒绝归属范围，费用接口失权保留独立错误',async()=>{
 let calls=[];globalThis.financialPorts={read:async()=>({recordId:'account-a',erpCustomerId:'customer-a',dataVisibility:'visible',contracts:[]}),erp:async()=>async(_path,args)=>{calls.push(args);return {data:{list:[],page:{count:args.objectType==='Project'?1:0}}};}};
 try{
 await assert.rejects(readFinancial({object:'accounts',recordId:'account-a'}),/project_range_unavailable/);
 globalThis.financialPorts.erp=async()=>async(_path,args)=>({data:{list:args.objectType==='Project'?[{id:'foreign',customerId:'customer-other'}]:[],page:{count:args.objectType==='Project'?1:0}}});
 await assert.rejects(readFinancial({object:'accounts',recordId:'account-a'}),/scope_mismatch/);
 globalThis.financialPorts.erp=async()=>async(_path,args)=>{if(args.objectType==='ReceiptItem')throw new Error('qiqi_http_403');return {data:{list:[],page:{count:0}}};};
 const d=await readFinancial({object:'accounts',recordId:'account-a'});assert.equal(d.sources.receipt.status,'unavailable');assert.equal(d.projects.length,0);
 }finally{delete globalThis.financialPorts;}
});


test('大会mock通过真实financial入口只补已获权指定项目的未来人力，真实实际投入不变且其他客户无mock',async()=>{
 const f=conferenceFixture(),pid=f.projects[0].id,p={...project(pid,'WC45VE642AT0009'),...f.sources.laborProfiles.rows[0],stagesCount:0,stages:[]};
 let recordId='01M4G1WX4W4NPXS9V99FSS8TG1';
 const response=rows=>({data:{list:rows,page:{count:rows.length}}});
 globalThis.financialPorts={read:async id=>({recordId:id,erpCustomerId:'WC45VE642AT0009',dataVisibility:'visible',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]}),erp:async()=>async(_path,args)=>{
  if(['WorkCalendar','WorkCalendarItem'].includes(args.objectType))throw new Error('qiqi_object_access_denied');
  if(args.objectType==='Project')return response([p]);
  if(args.objectType==='ProjectSchedule')return response(f.sources.tasks.rows);
  if(args.objectType==='WorkTask')return response([]);
  if(args.objectType==='TimesheetLine')return response(f.sources.laborActual.rows);
  if(args.objectType==='User')return response(f.sources.laborUsers.rows);
  if(args.objectType==='Rank')return response(f.sources.laborRanks.rows);
  return response([]);
 }};
 try{
  const d=await readFinancial({object:'accounts',recordId});
  assert.equal(d.projects[0].currencies[0].investment,56000);assert.equal(d.forward.labor.projects[0].remainingHours,704);assert.equal(d.forward.labor.projects[0].remainingCost,472000);
  assert.equal(d.forward.labor.projects[0].simulation.label,'大会工作日估算');assert.equal(d.forward.sources.laborCalendars.status,'unavailable');assert.equal(d.forward.forecast.surplus,null);assert.equal(d.costComplete,false);
  const other=await readFinancial({object:'accounts',recordId:'other-authorized-account'});assert.equal(other.forward.labor.projects[0].simulation,undefined);assert.equal(other.forward.forecast.remainingLaborCost,null);
  globalThis.financialPorts.read=async()=>{throw new Error('record_not_found')};await assert.rejects(readFinancial({object:'accounts',recordId}),/record_not_found/);
 }finally{delete globalThis.financialPorts;}
});


test('合同无税预计收入独立于实际确认、币种与项目按标的保留；失权、他客与草稿不生成预计收入',()=>{
 const f=fixture();f.sources.projects=ready([project('p1')]);
 f.sources.contractIncome=ready([{id:'s1',projectId:'p1',originAmount:800000,originAmountWithoutTax:754716.98,arContract:parent({id:'c1',customerId:'customer-a'})}]);
 const d=buildFinancialDetail(f);assert.equal(d.contractAmounts[0].netAmount,754716.98);assert.equal(d.contractAmounts[0].grossAmount,800000);assert.equal(d.currencies.length,0,'合同和收款不生成已确认收入');
 f.sources.contractIncome={status:'unavailable',code:'qiqi_object_access_denied'};assert.equal(buildFinancialDetail(f).contractAmounts,null);
 f.sources.contractIncome=ready([{id:'s1',projectId:'p1',originAmount:800000,originAmountWithoutTax:754716.98,arContract:parent({id:'c1',customerId:'other'})}]);
 assert.throws(()=>buildFinancialDetail(f),/scope_mismatch/);
 f.sources.contractIncome.rows[0].arContract=parent({id:'c1',customerId:'customer-a',billStatus:'BillStatus.draft'});assert.throws(()=>buildFinancialDetail(f),/status_invalid/);
});

test('CO-VIS-008 真实财务入口复验合同与项目归属后取无税预计收入，投影失权不抹掉实际投入且零写入',async()=>{
 let denied=false;const calls=[];
 const p={...project('p1'),stagesCount:0,stages:[],membersCount:0,members:[]};
 const contract={id:'c1',projectId:'p1',contractAmount:800000,receivedAmount:240000,outstandingAmount:560000};
 globalThis.financialPorts={read:async()=>({recordId:'account-a',erpCustomerId:'customer-a',dataVisibility:'visible',currencyCode:'CNY',asOfDate:'2026-10-13',contracts:[contract]}),erp:async()=>async(path,args)=>{
  calls.push({path,args});assert.equal(path,'/erx/api/v1/graphql');
  let rows=[];
  if(args.objectType==='Project')rows=[p];
  if(args.objectType==='ArContractSubjectMatterItem'){
   if(denied&&args.fields.includes('originAmountWithoutTax'))throw new Error('qiqi_object_access_denied');
   rows=[{id:'s1',projectId:'p1',originAmount:800000,originAmountWithoutTax:754716.98,arContract:parent({id:'c1',customerId:'customer-a'})}];
  }
  if(args.objectType==='ArContract')rows=[{id:'c1',projectId:'p1',customerId:'customer-a',billStatus:'BillStatus.effective',originAmount:800000,originReceiptAmount:240000,currency:c,arContractSettlementItemsCount:0,arContractSettlementItems:[]}];
  if(args.objectType==='TimesheetLine'&&args.fields.includes('workCost'))rows=[labor('p1',80,56000)];
  return {data:{list:rows,page:{count:rows.length}}};
 }};
 try{
  const d=await readFinancial({object:'accounts',recordId:'account-a'});
  assert.equal(d.contractAmounts[0].netAmount,754716.98);assert.equal(d.projects[0].currencies[0].income,0);
  assert.equal(d.projects[0].currencies[0].investment,56000);
  const read=calls.find(x=>x.args.objectType==='ArContractSubjectMatterItem'&&x.args.fields.includes('originAmountWithoutTax'));
  assert.equal(read.args.variables.customerId,'customer-a');assert.ok(read.args.variables.activeStatuses.includes('BillStatus.effective'));
  assert.equal(calls.filter(x=>x.args.objectType==='ArContractSubjectMatterItem').length,1,'成功时复用同一标的查询，不能增加出站数');
  denied=true;const blocked=await readFinancial({object:'accounts',recordId:'account-a'});
  assert.equal(blocked.contractAmounts,null);assert.equal(blocked.projects[0].currencies[0].investment,56000);
  assert.equal(blocked.sources.contractIncome.status,'unavailable');
  assert.ok(calls.every(x=>x.path==='/erx/api/v1/graphql'));
 }finally{delete globalThis.financialPorts;}
});


test('收款单投影兼容ContractView原引用，保留父单日期与穿透身份，冲突不静默选一侧',()=>{
 const f=fixture();f.sources.projects=ready([project()]);f.sources.receipt=ready([{id:'receipt-item',projectId:'project-a',arContractId:null,contract:{id:'contract-a'},originRcAmount:240000,rcCurrency:c,receipt:parent({transObjectId:'customer-a',code:'GA01',billTypeId:'receipt-type',businessDate:'2026-10-09'})}]);
 const d=buildFinancialDetail(f);assert.equal(d.receiptItems[0].contractId,'contract-a');assert.equal(d.receiptItems[0].documentId,'document-a');assert.equal(d.receiptItems[0].date,'2026-10-09');assert.equal(d.receiptItems[0].amount,240000);
 f.sources.receipt.rows[0].arContractId='other-contract';assert.throws(()=>buildFinancialDetail(f),/receipt_contract_mismatch/);
});
