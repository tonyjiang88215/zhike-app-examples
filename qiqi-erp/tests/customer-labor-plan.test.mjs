import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCustomerLabor} from '../src/server/customer-labor-plan.ts';
import {readCustomerForward} from '../src/server/customer-forward-read.ts';

import {laborFixture,ready} from './helpers/customer-labor-fixture.mjs';
const assignment=(taskId,userId,days,start,end)=>({id:`${taskId}-${userId}`,taskId,userId,scheduledDuration:days,scheduledEnter:start,scheduledLeave:end,projectRoleId:null});
const estimate=f=>buildCustomerLabor(f);
test('月中实际80小时快照不回算，计划剩余120小时/78400，进行中任务按人员拆分',()=>{
 const f=laborFixture(),r=estimate(f);assert.equal(r.remainingHours,120);assert.equal(r.remainingCost,78400);
 assert.deepEqual(r.projects[0].rows.filter(x=>x.taskId==='design').map(x=>[x.personId,x.actualHours,x.remainingHours,x.remainingCost]),[['manager',24,8,6400],['engineer',24,8,4800]]);
 assert.equal(r.projects[0].rows.filter(x=>x.taskId==='discovery').reduce((n,r)=>n+r.actualHours,0),32);
 const old=f.sources.laborActual.rows.map(r=>r.workCost);f.sources.tasks.rows[0].tasks[2].assignments[0].scheduledDuration+=10;f.sources.tasks.rows[0].tasks[2].scheduledFinish='2026-11-10';f.sources.tasks.rows[0].tasks[2].assignments[0].scheduledLeave='2026-11-10';f.sources.tasks.rows[0].tasks[3].scheduledStart='2026-11-11';f.sources.tasks.rows[0].tasks[3].scheduledFinish='2026-11-13';for(const a of f.sources.tasks.rows[0].tasks[3].assignments){a.scheduledEnter='2026-11-11';a.scheduledLeave='2026-11-13';}
 assert.equal(estimate(f).remainingCost,126400);assert.deepEqual(f.sources.laborActual.rows.map(r=>r.workCost),old);
});
test('未来量已知但缺工价仍保留小时，金额待估；不输出部分项目伪完整合计',()=>{
 const f=laborFixture();f.sources.laborRanks.rows[1].laborCostHour=null;const r=estimate(f);
 assert.equal(r.remainingHours,120);assert.equal(r.remainingCost,null);assert.ok(r.projects[0].rows.some(x=>x.remainingHours>0&&x.remainingCost===null));
});
test('资源工期0/负责人/日期跨度不能当投入数量；空任务计划不代表剩余成本0',()=>{
 let f=laborFixture();f.sources.tasks.rows[0].tasks[2].assignments[0].scheduledDuration=0;assert.equal(estimate(f).remainingCost,null);assert.equal(estimate(f).remainingHours,null);
 f=laborFixture();f.sources.tasks.rows[0].tasks=[];f.sources.tasks.rows[0].tasksCount=0;f.sources.laborUsers=ready([]);assert.equal(estimate(f).remainingCost,null);
});
test('逾期未完成仍保留尚待执行义务，百分比不作为工时扣减',()=>{
 const f=laborFixture(),t=f.sources.tasks.rows[0].tasks[2];t.scheduledStart='2026-10-01';t.scheduledFinish='2026-10-10';t.percentComplete=.95;
 Object.assign(t.assignments[0],{scheduledEnter:t.scheduledStart,scheduledLeave:t.scheduledFinish});const r=estimate(f);assert.equal(r.remainingCost,78400);assert.equal(r.projects[0].rows.find(x=>x.taskId==='develop').remainingHours,56);
});
test('跨截点工时、无任务的同期工时、实际超计划及任务汇总不符均不默算剩余',()=>{
 for(const mutate of [f=>f.sources.laborActual.rows[2].dateThru='2026-10-16',f=>f.sources.laborActual.rows[2].projectTaskId=null,f=>f.sources.tasks.rows[0].tasks[1].assignments[0].scheduledDuration=1,f=>f.sources.tasks.rows[0].tasks[1].workingHoursEffective=40]){
 const f=laborFixture();mutate(f);assert.equal(estimate(f).remainingCost,null);}
});
test('小时/人天单价采用已核定单位，日价不默认为小时价乘8',()=>{
 const f=laborFixture();for(const r of f.sources.laborActual.rows){r.costRate=r.indvRoleId==='manager'?5000:3500;r.timesheet.costRateTypeId='WorkCostRateType.daily';r.workCost=r.hours/8*r.costRate;}
 const r=estimate(f);assert.equal(r.remainingCost,58500);assert.ok(r.projects[0].rows.filter(r=>r.remainingHours>0).every(r=>r.rateUnit==='day'));
});
test('价格币种、历史单位歧义、实际取价不同及项目多职级不自动选择',()=>{
 for(const mutate of [f=>f.sources.laborActual.rows.forEach(x=>x.timesheet.currency.code='USD'),f=>{f.sources.laborActual.rows[0].timesheet.costRateTypeId='WorkCostRateType.daily';f.sources.laborActual.rows[0].costRate=5000;f.sources.laborActual.rows[0].workCost=10000;},f=>f.sources.laborActual.rows[2].costRate=1500,f=>{f.sources.laborProfiles.rows[0].members.push({...f.sources.laborProfiles.rows[0].members[0],id:'other-member',rankId:'rank-e'});f.sources.laborProfiles.rows[0].membersCount++;}]){
 const f=laborFixture();mutate(f);assert.equal(estimate(f).remainingCost,null);}
});
test('阶段不重复加资源、独立快捷任务可计量，计划并存/变更/同ID重叠拒绝伪合计',()=>{
 let f=laborFixture(),stage={...f.sources.tasks.rows[0].tasks[0],id:'stage',elementTypeId:'Stage',assignments:[],assignmentsCount:0};f.sources.tasks.rows[0].tasks.push(stage);f.sources.tasks.rows[0].tasksCount++;assert.equal(estimate(f).remainingCost,78400);
 f=laborFixture();const w={...f.sources.tasks.rows[0].tasks[2],id:'work',billStatus:'BillStatus.effective',assignments:[assignment('work','engineer',1,'2026-10-19','2026-10-20')],assignmentsCount:1};f.sources.workTasks=ready([w]);assert.equal(estimate(f).remainingCost,83200);
 f=laborFixture();f.sources.tasks.rows.push({...f.sources.tasks.rows[0],id:'another',tasks:[],tasksCount:0});assert.equal(estimate(f).remainingCost,null);
 f=laborFixture();f.sources.tasks.rows[0].changeVersion=1;f.sources.tasks.rows[0].baseBillId='schedule';assert.equal(estimate(f).remainingCost,78400);f.sources.tasks.rows[0].isChangeBill=true;assert.equal(estimate(f).remainingCost,null);
 f=laborFixture();f.sources.workTasks=ready([{...f.sources.tasks.rows[0].tasks[2],billStatus:'BillStatus.effective'}]);assert.throws(()=>estimate(f),/duplicate_task/);
});
test('任务指定项目角色时只取同角色职级，不套用其他角色或个人默认价',()=>{
 const f=laborFixture(),t=f.sources.tasks.rows[0].tasks[2];t.assignments[0].projectRoleId='developer-role';
 const member=f.sources.laborProfiles.rows[0].members[1];member.projectRoleId='other-role';
 assert.equal(estimate(f).remainingCost,null);
 member.projectRoleId='developer-role';assert.equal(estimate(f).remainingCost,78400);
});
test('全时资源工期超过进入离开区间时待核，不按日期跨度修正数量',()=>{
 const f=laborFixture();f.sources.tasks.rows[0].tasks[2].assignments[0].scheduledDuration=100;
 const r=estimate(f);assert.equal(r.remainingHours,null);assert.equal(r.remainingCost,null);
 assert.ok(r.projects[0].rows.find(r=>r.taskId==='develop').issues.some(x=>x.includes('超过进入离开区间')));
});
test('源缺口、共享客户分摊及外国项目/人员/Rank、重复明细严格区分',()=>{
 let f=laborFixture();f.sources.laborRanks={status:'unavailable',code:'qiqi_http_403'};assert.equal(estimate(f).remainingCost,null);
 f=laborFixture();f.projects[0].shared=true;const x=estimate(f);assert.equal(x.remainingCost,null);assert.equal(x.projects[0].remainingCost,78400);assert.equal(x.knownRemainingCost,0);
 for(const mutate of [f=>f.sources.laborActual.rows[0].projectId='foreign',f=>f.sources.laborUsers.rows.push({id:'foreign',rankId:'rank-m'}),f=>f.sources.laborRanks.rows.push({id:'foreign'}),f=>f.sources.laborActual.rows.push({...f.sources.laborActual.rows[0]}),f=>f.sources.tasks.rows[0].tasksCount=100]){
 const f=laborFixture();mutate(f);assert.throws(()=>estimate(f),/scope_mismatch|duplicate|incomplete/);}
});
test('实际forward读取仅查可信项目/引用人员和工价，新增来源拒绝不拖垮合同计划',async()=>{
 const f=laborFixture(),calls=[];
 const business={recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]};
 const source=async(key,type,fields,criteria,variables)=>{calls.push({key,type,fields,criteria,variables});const k=key.slice(8);return k==='stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[k]??ready([]);};
 const r=await readCustomerForward(business,f.projects,source);assert.equal(r.forecast.remainingLaborCost,78400);assert.equal(r.forecast.futureHours,120);
 assert.ok(calls.find(c=>c.type==='User').variables?.userIds?.includes('manager'));assert.ok(!calls.some(c=>c.type==='ResourcePlan'));assert.equal(r.forecast.surplus,null);
 const denied=await readCustomerForward(business,f.projects,async(...a)=>a[1]==='Rank'?{status:'unavailable',code:'qiqi_object_access_denied'}:source(...a));
 assert.equal(denied.forecast.remainingLaborCost,null);assert.deepEqual(denied.receipts,{future:0,overdue:0,unscheduled:0,undated:0,outstanding:0});
});


test('历史工时人员可以展示但不混入当前任务估算名单，剩余人工仍按当前资源计算',async()=>{
 const f=laborFixture();f.sources.laborActual.rows.push({...f.sources.laborActual.rows[0],id:'historical-time',projectTaskId:'old-task',indvRoleId:'historical-user',rankId:'historical-rank',hours:8,workCost:800,dateFrom:'2026-09-01',dateThru:'2026-09-01'});
 f.sources.laborUsers.rows.push({id:'historical-user',name:'历史人员',rankId:'historical-rank'});f.sources.laborRanks.rows.push({id:'historical-rank',isDisabled:false,laborCostHour:9999});
 const source=async(key)=>key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);
 const result=await readCustomerForward({recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]},f.projects,source);
 assert.equal(result.labor.projects[0].remainingCost,78400);assert.equal(result.labor.projects[0].remainingHours,120);assert.equal(result.actualLabor.find(r=>r.personId==='historical-user').personLabel,'历史人员');assert.equal(result.actualLabor.find(r=>r.personId==='historical-user').cost,800);
});
