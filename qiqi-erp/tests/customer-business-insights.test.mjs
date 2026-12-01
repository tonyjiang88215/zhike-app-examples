import test from 'node:test';
import assert from 'node:assert/strict';
import {actualLaborMonths,contractReceiptTree,deliveryFacts,executionState,receiptPlanState} from '../src/app/customer-business-insights.ts';
test('CO-VIS-011 合同三级严格按两个ID匹配：同额同日不猜配，跨合同planId不能串入，累计实收不被款单合计覆盖',()=>{
 const a={id:'a',contractId:'c1',amount:100,received:100,remaining:0,date:'2026-10-01'},b={...a,id:'b',contractId:'c2'};
 const r=(id,contractId,planId)=>({id,contractId,planId,amount:100,date:'2026-10-01'});
 const s={business:{contracts:[{id:'c1'},{id:'c2'}]},plans:[a,b],receipts:[r('good','c1','a'),r('no-plan','c1',null),r('unknown-plan','c1','x'),r('wrong-contract','c2','a')]};
 const x=contractReceiptTree(s);assert.deepEqual(x[0].periods[0].receipts.map(r=>r.id),['good']);assert.equal(x[0].unlinked.length,2);assert.equal(x[1].unlinked[0].id,'wrong-contract');assert.equal(x[1].periods[0].receipts.length,0);assert.equal(a.received,100);assert.equal(receiptPlanState(a,'2026-10-13'),'已收');
});
test('CO-VIS-011 按时率只统计完成且日期齐全；任务状态、逾期未完成和应开始未开始不混，阶段不进任务分母',()=>{
 const base={projectId:'p',plannedStart:'2026-10-01',plannedFinish:'2026-10-05',label:'任务'};
 const tasks=[{...base,id:'a',done:true,actualFinish:'2026-10-04'},{...base,id:'b',done:true,actualFinish:'2026-10-06'},{...base,id:'c',done:true,status:'',actualFinish:null},{...base,id:'d',done:false,status:'TaskStatus.todo'},{...base,id:'e',done:false,actualStart:'2026-10-02'}];
 const scope={detail:{forward:{sources:{stages:{status:'ready'}}}},tasks,tasksReady:true,projects:[{id:'p',label:'项目'}],asOfDate:'2026-10-13',events:[{...base,id:'stage:a',kind:'stage',status:'TaskStatus.todo'}]};const r=deliveryFacts(scope);
 assert.equal(r.onTimeRate,50);assert.equal(r.dated.length,2);assert.equal(r.late.length,2);assert.equal(r.waiting.length,1);assert.equal(r.counts.done,3);assert.equal(r.counts.doing,1);assert.equal(r.events.length,6);assert.equal(r.overdueEvents.length,3);assert.equal(executionState({status:'unrecognized'}),'unknown');scope.tasksReady=false;assert.equal(deliveryFacts(scope).onTimeRate,null);
});
test('CO-VIS-011 月度实际成本加待归属等于原单成本，跨月不整笔归月底，缺来源不伪零',()=>{
 const row=(id,from,thru,cost,hours=8)=>({id,date:thru,dateFrom:from,dateThru:thru,cost,hours});const actual=[row('daily','2026-10-06','2026-10-06',6400),row('cross','2026-09-30','2026-10-01',8000),row('missing',null,null,4800),row('refund','2026-10-06','2026-10-06',-400)];
 const m=actualLaborMonths(actual,true);assert.equal(m.rows[0].cost,6000);assert.equal(m.unassignedCost,12800);assert.equal(m.rows.reduce((n,r)=>n+r.cost,0)+m.unassignedCost,actual.reduce((n,r)=>n+r.cost,0));assert.equal(actualLaborMonths([],false).ready,false);
});
test('CO-VIS-011 近期无节点不代表完工：全完成、未来较远、逾期、无计划与来源缺口分别保留事实',()=>{
 const task={id:'t',projectId:'p',label:'验收',plannedFinish:'2026-10-10',done:true,status:'TaskStatus.done',actualFinish:'2026-10-09'};
 const scope={detail:{forward:{sources:{stages:{status:'ready'}}}},tasks:[task],tasksReady:true,projects:[{id:'p'}],asOfDate:'2026-10-13',events:[]};
 const done=deliveryFacts(scope);assert.equal(done.soon.length,0);assert.equal(done.allComplete,true);assert.equal(done.nextFuture,null);
 scope.projects.push({id:'unplanned'});assert.equal(deliveryFacts(scope).allComplete,false);scope.projects.pop();
 scope.tasks=[{...task,done:false,status:'TaskStatus.todo',actualFinish:null,plannedFinish:'2026-11-30'}];
 const future=deliveryFacts(scope);assert.equal(future.soon.length,0);assert.equal(future.allComplete,false);assert.equal(future.nextFuture.id,'task:t');
 scope.tasks=[{...scope.tasks[0],plannedFinish:'2026-10-10'}];const late=deliveryFacts(scope);assert.equal(late.allComplete,false);assert.equal(late.overdueEvents.length,1);assert.equal(late.nextFuture,null);
 scope.tasks=[{...scope.tasks[0],plannedFinish:null}];assert.equal(deliveryFacts(scope).allComplete,false);
 scope.tasks=[];assert.equal(deliveryFacts(scope).allComplete,false);
 scope.tasks=[task];scope.detail.forward.sources.stages.status='unavailable';assert.equal(deliveryFacts(scope).allComplete,false);
 scope.detail.forward.sources.stages.status='ready';scope.tasksReady=false;assert.equal(deliveryFacts(scope).allComplete,false);
 scope.tasksReady=true;scope.events=[{id:'stage:s',kind:'stage',projectId:'p',status:'TaskStatus.todo',plannedFinish:'2026-10-10'}];assert.equal(deliveryFacts(scope).allComplete,false);
});
