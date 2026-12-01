import assert from 'node:assert/strict';
import test from 'node:test';
import {conferenceFixture} from './helpers/conference-labor-fixture.mjs';
import {buildCustomerLabor} from '../src/server/customer-labor-plan.ts';
import {applyConferenceLaborSimulation} from '../src/server/conference-labor-simulation.ts';
const projectId='2FH0KG6427W007M';
const business={recordId:'01M4G1WX4W4NPXS9V99FSS8TG1',erpCustomerId:'WC45VE642AT0009',currencyCode:'CNY'};
const apply=(f,b=business)=>{const original=buildCustomerLabor(f);return {original,result:applyConferenceLaborSimulation(b,f.projects,f.sources,original)};};

test('大会指定项目只模拟未来人工，按真实任务/工价/实际扣减算出704小时472000，来源不伪装成功',()=>{
 const f=conferenceFixture(),before=JSON.stringify(f),{original,result}=apply(f);
 assert.equal(original.remainingCost,null);assert.equal(result.projects[0].remainingHours,704);assert.equal(result.projects[0].remainingCost,472000);
 assert.equal(result.projects[0].simulation.label,'大会工作日估算');assert.equal(result.projects[0].rows.reduce((n,r)=>n+r.actualHours,0),80);
 assert.equal(JSON.stringify(f),before);assert.equal(f.sources.laborCalendars.status,'unavailable');assert.equal(result.knownRemainingCost,472000);
});

test('其他CRM租户/客户/币种、缺项目、共享归属和额外未核定项目不取得模拟客户完整合计',()=>{
 for(const b of [{...business,recordId:'other-account'},{...business,erpCustomerId:'other-customer'},{...business,currencyCode:'USD'}]){const f=conferenceFixture(),{original,result}=apply(f,b);assert.equal(result,original);}
 const f=conferenceFixture(),original=buildCustomerLabor(f);f.projects[0].shared=true;assert.equal(applyConferenceLaborSimulation(business,f.projects,f.sources,original),original);
 f.projects[0].shared=false;original.projects.push({projectId:'other-project',projectLabel:'旧项目',shared:false,remainingHours:null,remainingCost:null,issues:['计划缺失'],rows:[]});
 const r=applyConferenceLaborSimulation(business,[...f.projects,{id:'other-project',label:'旧项目',shared:false,ownershipUnknown:false}],f.sources,original);
 assert.equal(r.projects[0].remainingCost,472000);assert.equal(r.projects[1].remainingCost,null);assert.equal(r.remainingCost,null);assert.equal(r.remainingHours,null);
});

test('人员、工价、实际或任务来源缺页及拒绝不能被大会日历规则掩盖',()=>{
 for(const [key,code] of [['laborRanks','qiqi_object_access_denied'],['laborUsers','qiqi_object_access_denied'],['tasks','customer_financial_page_invalid'],['laborActual','qiqi_transport_error']]){const f=conferenceFixture(),original=buildCustomerLabor(f);f.sources[key]={status:'unavailable',code};assert.equal(applyConferenceLaborSimulation(business,f.projects,f.sources,original),original);}
 const f=conferenceFixture();f.sources.laborCalendars={status:'ready',rows:[{id:'J6KMRX514WQ000V',disabledTime:null}]};const {result}=apply(f);assert.equal(result.projects[0].remainingCost,472000);
});

test('排期和新增实绩变化后按原单动态重算，不固定旧演示量',()=>{
 const f=conferenceFixture();f.sources.laborActual.rows.find(r=>r.projectTaskId==='2FH0KG6427W00CE').hours=25;f.sources.tasks.rows[0].tasks[1].workingHoursEffective=49;const a=apply(f);assert.equal(a.result.projects[0].remainingHours,703);
 const changed=conferenceFixture();changed.sources.tasks.rows[0].tasks[2].assignments[0].scheduledLeave='2026-12-01';changed.sources.tasks.rows[0].tasks[2].scheduledFinish='2026-12-01';const b=apply(changed);assert.equal(b.result.projects[0].remainingHours,712);assert.equal(b.result.projects[0].remainingCost,476800);
});
