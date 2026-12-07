import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarPlanHours} from '../src/server/customer-work-calendar.ts';
import {buildCustomerLabor} from '../src/server/customer-labor-plan.ts';
import {readCustomerForward} from '../src/server/customer-forward-read.ts';
import {laborFixture,ready} from './helpers/customer-labor-fixture.mjs';
const rules=()=>[
 {id:'week',calendarId:'cal',isBasic:true,startDate:null,endDate:null,rruleExpr:'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR',hours:8,priority:0,workdayTypeId:'WorkDayType_WorkDay'},
 {id:'off',calendarId:'cal',isBasic:true,startDate:null,endDate:null,rruleExpr:'FREQ=WEEKLY;INTERVAL=1;BYDAY=SU,SA',hours:0,priority:0,workdayTypeId:'WorkDayType_DayOff'},
 {id:'holiday',calendarId:'cal',isBasic:false,startDate:'2026-10-01T00:00:00+08:00',endDate:'2026-10-07T00:00:00+08:00',rruleExpr:'FREQ=DAILY;INTERVAL=1',hours:0,priority:10,workdayTypeId:'WorkDayType_Holiday'},
 {id:'swap',calendarId:'cal',isBasic:false,startDate:'2026-10-10T00:00:00+08:00',endDate:'2026-10-10T00:00:00+08:00',rruleExpr:'FREQ=DAILY;INTERVAL=1',hours:8,priority:10,workdayTypeId:'WorkDayType_WorkDay'},
];
const calendar=()=>({laborCalendars:ready([{id:'cal',disabledTime:null}]),laborCalendarRules:ready(rules())});
const fixture=()=>{const f=laborFixture();Object.assign(f.sources,calendar());f.sources.laborProfiles.rows[0].workCalendarId='cal';f.asOfDate='2026-10-12';
 const dates=[['2026-10-06','2026-10-07'],['2026-10-09','2026-10-13'],['2026-10-14','2026-10-22'],['2026-10-23','2026-10-27']];
 f.sources.tasks.rows[0].tasks.forEach((t,i)=>{[t.scheduledStart,t.scheduledFinish]=dates[i];for(const a of t.assignments)Object.assign(a,{scheduledDuration:0,scheduledEnter:t.scheduledStart,scheduledLeave:t.scheduledFinish});});
 for(const a of f.sources.laborActual.rows){Object.assign(a,a.projectTaskId==='discovery'?{dateFrom:'2026-10-06',dateThru:'2026-10-07'}:{dateFrom:'2026-10-09',dateThru:'2026-10-11'});}
 return f;};
test('日历全时量含法定假期和调休，不把自然日乘8；按真实计划剩余120h/78400',()=>{
 const s=calendar();assert.equal(calendarPlanHours(s,'cal','2026-10-01','2026-10-07'),0);assert.equal(calendarPlanHours(s,'cal','2026-10-09','2026-10-13'),32);
 assert.equal(calendarPlanHours(s,'cal','2026-10-14','2026-10-22'),56);assert.equal(calendarPlanHours(s,'cal','2026-10-23','2026-10-27'),24);
 const f=fixture(),r=buildCustomerLabor(f);assert.equal(r.remainingHours,120);assert.equal(r.remainingCost,78400);
 assert.deepEqual(r.projects[0].rows.filter(r=>r.taskId==='design').map(r=>[r.plannedHours,r.actualHours,r.remainingHours,r.quantityBasis]),[[32,24,8,'calendar_full_time'],[32,24,8,'calendar_full_time']]);
 assert.equal(f.sources.laborActual.rows.reduce((n,r)=>n+r.workCost,0),56000);
});
test('缺页/403、未知规则、优先级冲突、停用、超范围以及零日历不输出伪估算',()=>{
 for(const mutate of [s=>s.laborCalendarRules={status:'unavailable',code:'denied'},s=>s.laborCalendarRules.rows[0].rruleExpr+=';COUNT=5',s=>s.laborCalendarRules.rows.push({...rules()[3],id:'conflict',hours:4}),s=>s.laborCalendarRules.rows.splice(0,2),s=>s.laborCalendars.rows[0].disabledTime='2026-10-09']){
  const s=calendar();mutate(s);assert.throws(()=>calendarPlanHours(s,'cal','2026-10-09','2026-10-13'));
 }
 assert.throws(()=>calendarPlanHours(calendar(),'cal','2026-01-01','2027-01-02'));
 const f=fixture();f.sources.tasks.rows[0].tasks[1].assignments[0].scheduledLeave='2026-10-10';assert.equal(buildCustomerLabor(f).remainingCost,null);
});
test('真实forward编排只查项目引用日历，外日历/外规则拒绝，公开日历故障保留合同事实',async()=>{
 const f=fixture(),calls=[],business={recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]};
 const source=async(key,type,fields,criteria,variables)=>{calls.push({key,type,criteria,variables});return key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);};
 const r=await readCustomerForward(business,f.projects,source);assert.equal(r.forecast.remainingLaborCost,78400);
 assert.deepEqual(calls.find(r=>r.type==='WorkCalendarItem').variables,{calendarIds:['cal']});
 const denied=await readCustomerForward(business,f.projects,async(...args)=>args[1]==='WorkCalendarItem'?{status:'unavailable',code:'qiqi_object_access_denied'}:source(...args));
 assert.equal(denied.forecast.remainingLaborCost,null);assert.equal(denied.receipts.outstanding,0);
 for(const mutate of [s=>s.laborCalendarRules.rows[0].calendarId='other',s=>s.laborCalendars.rows[0].id='other']){const x=fixture();mutate(x.sources);assert.throws(()=>buildCustomerLabor(x),/scope_mismatch/);}
});
test('计划读取的并发保持在Runner公开HTTPS上限以内，不因新增来源挤掉快捷任务',async()=>{
 const f=fixture();let active=0,max=0;
 const result=await readCustomerForward({recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]},f.projects,async(key)=>{
  active++;max=Math.max(max,active);assert.ok(active<=3);
  try {await new Promise(resolve=>setTimeout(resolve,2));return key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);}
  finally {active--;}
 });
 assert.equal(max,3);assert.equal(result.forecast.remainingLaborCost,78400);assert.equal(result.sources.workTasks.status,'ready');
});
test('公开引用对象与外键归一；缺人员不展示实际0，冲突引用不能按姓名猜测',async()=>{
 const f=fixture();for(const t of f.sources.tasks.rows[0].tasks)for(const a of t.assignments){a.user={id:a.userId};delete a.userId;}
 for(const p of f.sources.laborProfiles.rows)for(const m of p.members){m.user={id:m.userId};m.rank={id:m.rankId};delete m.userId;delete m.rankId;}
 for(const a of f.sources.laborActual.rows){a.indvRoleUser={id:a.indvRoleId};delete a.indvRoleId;}
 const source=async(key)=>key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);
 const business={recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]};
 const r=await readCustomerForward(business,f.projects,source);assert.equal(r.forecast.remainingLaborCost,78400);assert.equal(r.labor.projects[0].rows.filter(x=>x.taskId==='design').reduce((n,x)=>n+x.actualHours,0),48);
 const missing=fixture();delete missing.sources.tasks.rows[0].tasks[1].assignments[0].userId;const m=buildCustomerLabor(missing);assert.equal(m.projects[0].rows.find(x=>x.personId===null).actualHours,null);assert.equal(m.remainingCost,null);
 f.sources.tasks.rows[0].tasks[1].assignments[0].user={id:'foreign'};
 const conflict=await readCustomerForward(business,f.projects,source);assert.equal(conflict.forecast.remainingLaborCost,null);
});
test('嵌套资源缺日期时只按可信资源ID读具体对象，日期缺失/外国任务不回退任务跨度',async()=>{
 const run=async mutate=>{const f=fixture(),resources=[];
  for(const t of f.sources.tasks.rows[0].tasks)if(t.statusId!=='TaskStatus.done')for(const a of t.assignments){resources.push({...a});delete a.scheduledEnter;delete a.scheduledLeave;}
  mutate?.(resources);const calls=[];
  const r=await readCustomerForward({recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]},f.projects,async(key,type,fields,criteria,variables)=>{
    calls.push({type,criteria,variables});return key==='forward_laborProjectResources'?ready(resources):key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);});
  return {r,calls};
 };
 const good=await run();assert.equal(good.r.forecast.remainingLaborCost,78400);assert.equal(good.calls.filter(c=>c.type==='ProjectTaskAssignment').length,1);assert.ok(Object.values(good.calls.find(c=>c.type==='ProjectTaskAssignment').variables??{}).flat().includes('design-manager'));
 for(const mutate of [r=>r[0].taskId='foreign',r=>delete r[0].scheduledEnter,r=>r[1]={...r[0]}]){const {r}=await run(mutate);assert.equal(r.forecast.remainingLaborCost,null);assert.equal(r.sources.laborProjectResources.status,'unavailable');assert.equal(r.sources.tasks.status,'ready');}
});
test('阶段与非叶子快捷任务不查询资源日期，不浪费运行时出站次数',async()=>{
 const f=fixture();f.sources.workTasks=ready([{id:'stage',name:'阶段',projectId:'p1',elementTypeId:'Stage',isLeaf:false,billStatus:'BillStatus.effective',assignmentsCount:1,assignments:[{id:'stage-resource',taskId:'stage',userId:'manager'}]}]);
 const r=await readCustomerForward({recordId:'crm-a',erpCustomerId:'erp-a',currencyCode:'CNY',asOfDate:f.asOfDate,contracts:[]},f.projects,async(key,type)=>{
  assert.notEqual(type,'WorkTaskAssignment');return key==='forward_stages'?ready([{id:'p1',stagesCount:0,stages:[]}]):f.sources[key.slice(8)]??ready([]);
 });assert.equal(r.forecast.remainingLaborCost,78400);assert.equal(r.sources.laborWorkResources.status,'ready');
});
