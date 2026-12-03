import type { CustomerOperatingScope } from './customer-business-presentation.js';
import type { CustomerForward, ForwardEvent, ReceiptPlan } from '../server/customer-forward.js';

export const businessDays=(later:string,earlier:string)=>Math.round((Date.parse(`${later}T00:00:00Z`)-Date.parse(`${earlier}T00:00:00Z`))/86400000);
/** 完成状态和实际日期分别保留，缺日期时不伪造按时率。 */
export function executionState(t: {done?:boolean;status?:string;actualStart?:string|null;actualFinish?:string|null}) {
  if(t.done||t.actualFinish||t.status==='TaskStatus.done')return 'done';
  if(t.actualStart||['TaskStatus.doing','TaskStatus.inProgress','TaskStatus.started'].includes(t.status??''))return 'doing';
  if(['TaskStatus.todo','TaskStatus.notStarted'].includes(t.status??''))return 'todo';
  return 'unknown';
}
export function deliveryFacts(scope:CustomerOperatingScope) {
  const tasks=scope.tasks,counts={done:0,doing:0,todo:0,unknown:0};
  for(const t of tasks)counts[executionState(t)]++;
  const late=tasks.filter(t=>executionState(t)!=='done'&&t.plannedFinish&&t.plannedFinish<scope.asOfDate);
  const waiting=tasks.filter(t=>executionState(t)==='todo'&&t.plannedStart&&t.plannedStart<scope.asOfDate);
  const dated=tasks.filter(t=>executionState(t)==='done'&&t.actualFinish&&t.plannedFinish);
  const onTime=dated.filter(t=>t.actualFinish!<=t.plannedFinish!).length;
  const leafIds=new Set(tasks.map(t=>t.id));
  const stageEvents=scope.events.filter(e=>e.kind==='stage');
  const taskEvents:ForwardEvent[]=tasks.map(t=>({id:`task:${t.id}`,kind:'task',label:t.label,projectId:t.projectId,projectLabel:scope.projects.find(p=>p.id===t.projectId)?.label??'项目',plannedStart:t.plannedStart,plannedFinish:t.plannedFinish,actualStart:t.actualStart??null,actualFinish:t.actualFinish??null,status:t.done?'TaskStatus.done':t.status??'',amount:null,contractId:null,stageId:null}));
  // 旧响应仍可展示已核验事件；新响应只显示执行叶任务和独立阶段。
  const events=[...stageEvents,...(scope.tasksReady?taskEvents:scope.events.filter(e=>e.kind==='task'&&(!leafIds.size||leafIds.has(e.id.slice(5)))))];
  const overdueEvents=events.filter(e=>executionState(e)!=='done'&&e.plannedFinish&&e.plannedFinish<scope.asOfDate);
  const soon=events.filter(e=>executionState(e)!=='done'&&e.plannedFinish&&e.plannedFinish>=scope.asOfDate&&businessDays(e.plannedFinish,scope.asOfDate)<=14).sort((a,b)=>a.plannedFinish!.localeCompare(b.plannedFinish!));
  const nodesReady=scope.tasksReady&&scope.detail.forward?.sources.stages?.status==='ready';
  const nextFuture=events.filter(e=>executionState(e)!=='done'&&e.plannedFinish&&e.plannedFinish>=scope.asOfDate).sort((a,b)=>a.plannedFinish!.localeCompare(b.plannedFinish!))[0]??null;
  return {counts,late,waiting,dated,onTime,events,overdueEvents,soon,nodesReady,nextFuture,
    allComplete:nodesReady&&events.length>0&&scope.projects.every(p=>events.some(e=>e.projectId===p.id))&&events.every(e=>executionState(e)==='done'),
    onTimeRate:scope.tasksReady&&dated.length?onTime/dated.length*100:null};
}
/** 只按合同 ID 和计划行 ID 关联，未知或冲突款单保留在合同下，不按金额/日期猜配。 */
export function contractReceiptTree(scope:CustomerOperatingScope) {
  return scope.business.contracts.map(contract=>{
    const receipts=scope.receipts.filter(r=>r.contractId===contract.id);
    const plans=scope.plans.filter(p=>p.contractId===contract.id).slice().sort((a,b)=>a.sequence!=null&&b.sequence!=null?a.sequence-b.sequence:(a.date??'9999').localeCompare(b.date??'9999'));
    const ids=new Set(plans.map(p=>p.id));
    return {contract,periods:plans.map(plan=>({plan,receipts:receipts.filter(r=>r.planId===plan.id)})),unlinked:receipts.filter(r=>!r.planId||!ids.has(r.planId))};
  });
}
export function receiptPlanState(plan:ReceiptPlan,asOfDate:string) {
  if(plan.remaining<=0)return plan.received>plan.amount?'超额实收':'已收';
  if(plan.date&&plan.date<asOfDate)return plan.received>0?'逾期部分未收':'逾期未收';
  return plan.received>0?'部分已收':plan.date?'未到期':'未排期';
}
/** 月度图仅使用同月原始区间的实际人工成本；跨月/缺日期单列待归属，绝不整笔归到结束月。 */
export function actualLaborMonths(actual:NonNullable<CustomerForward['actualLabor']>,ready:boolean) {
  const grouped=new Map<string,{month:string;hours:number;cost:number}>();
  let unassignedCost=0,unassignedHours=0;
  for(const r of actual){const from=r.dateFrom,thru=r.dateThru;
    if(!from||!thru||from>thru||from.slice(0,7)!==thru.slice(0,7)){unassignedCost+=r.cost;unassignedHours+=r.hours;continue;}
    const month=from.slice(0,7),row=grouped.get(month)??{month,hours:0,cost:0};row.hours+=r.hours;row.cost+=r.cost;grouped.set(month,row);
  }
  return {ready,rows:[...grouped.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(r=>({...r,cost:Math.round(r.cost*100)/100})),unassignedCost:Math.round(unassignedCost*100)/100,unassignedHours};
}
