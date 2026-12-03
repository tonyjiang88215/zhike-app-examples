import type { CustomerBusinessView } from './business-data.js';
import { financialAmount, financialId, financialRow, type FinancialSources, type ProjectFinancial } from './customer-financial-data.js';

export type ForwardEvent = {
  id: string; kind: 'stage' | 'task' | 'receipt'; label: string; projectId: string | null; projectLabel: string;
  /** 上海业务日；计划日期不能被今天替换为虚构的重新排期。 */
  plannedStart: string | null; plannedFinish: string | null; actualStart: string | null; actualFinish: string | null;
  amount: number | null; contractId: string | null; stageId: string | null; status: string;
};
export type ReceiptPlan = {
  id:string; contractId:string; projectId:string|null; stageId:string|null; date:string|null;
  /** 完整期次原币金额与来源累计实收，不能用关联款单之和覆盖。 */
  amount:number; received:number; remaining:number;
  /** ERP 原期序和用途，未提供时仅按计划日期排序展示。 */
  sequence?:number|null; label?:string;
};
export type CustomerForward = {
  /** 包括已收完期次；undefined 表示旧响应或来源未能读取。 */
  receiptPlans?: ReceiptPlan[];
  asOfDate: string; events: ForwardEvent[];
  /** 已通过项目、人员与父单校验的实际工时；历史成本保留workCost。 */
  actualLabor?: Array<{id:string;projectId:string;taskId:string|null;personId:string|null;personLabel:string;hours:number;cost:number;currencyCode:string;date:string|null;dateFrom?:string|null;dateThru?:string|null;documentId:string;code:string;billTypeId:string|null}>;
  executionTasks?: Array<{id:string;projectId:string;label:string;done:boolean;plannedStart:string|null;plannedFinish:string|null;actualStart?:string|null;actualFinish?:string|null;status?:string}>;
  receipts: { future: number; overdue: number; unscheduled: number; undated: number; outstanding: number } | null;
  sources: Record<string, { status: 'ready'; count: number } | { status: 'unavailable'; code: string }>;
  /** 空值表示缺少可靠预测依据，不等于没有未来收入或成本。 */
  forecast: { futureHours: number | null; remainingLaborCost: number | null; futureIncome: null; otherRemainingCost: null; surplus: null };
  labor?: import('./customer-labor-plan.js').CustomerLaborEstimate;
  notes: string[];
};
export function forwardDate(value: unknown): string | null {
  if (value == null || value === '' || value === 0) return null;
  // 与既有合同读取合同一致，公开 ERP 可能返回秒/毫秒时间戳；CLI 则已转成日期文字。
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value))) {
    const n=Number(value),d=new Date(n<10_000_000_000?n*1000:n);
    if(!Number.isFinite(n)||!Number.isFinite(d.getTime()))throw new Error('customer_forward_date_invalid');
    return new Date(d.getTime()+8*3600000).toISOString().slice(0,10);
  }
  if (typeof value !== 'string') throw new Error('customer_forward_date_invalid');
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d=new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==value) throw new Error('customer_forward_date_invalid');
    return value;
  }
  // 无显式时区的 ERP 本地时间按上海解释，不使用 Runner 的 UTC 默认时区。
  const local=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(value);
  if (!local&&!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error('customer_forward_date_invalid');
  forwardDate(value.slice(0,10));
  const d=new Date(local?`${value}+08:00`:value); if (!Number.isFinite(d.getTime())) throw new Error('customer_forward_date_invalid');
  return new Date(d.getTime()+8*3600000).toISOString().slice(0,10);
}
const optionalId=(v:unknown)=>v==null||v===''?null:financialId(v);
const label=(v:unknown)=>typeof v==='string'?v.trim().slice(0,160):'';
const add=(a:number,b:number)=>financialAmount(a+b);
const list=(v:unknown)=>{if(!Array.isArray(v)||v.length>1000)throw new Error('customer_forward_incomplete');return v.map(financialRow);};
const rows=(s:FinancialSources,key:string)=>s[key]?.status==='ready'?s[key].rows:[];

export function buildCustomerForward({business,projects,sources:s}: { business: Pick<CustomerBusinessView,'recordId'|'erpCustomerId'|'currencyCode'|'asOfDate'|'contracts'>; projects: Pick<ProjectFinancial,'id'|'label'|'shared'|'ownershipUnknown'>[]; sources: FinancialSources }): CustomerForward {
  const asOfDate=forwardDate(business.asOfDate)!;
  const byProject=new Map(projects.map(p=>[p.id,p]));
  const projectLabel=(id:string|null)=>{const p=id?byProject.get(id):null;return p?`${p.label}${p.shared?' · 共享项目':p.ownershipUnknown?' · 归属待核实':''}`:id?'关联项目未读取':'无项目';};
  const receiptPlans:ReceiptPlan[]=[];
  const events:ForwardEvent[]=[];const seen=new Set<string>();
  const unique=(prefix:string,id:unknown)=>{const key=`${prefix}:${financialId(id)}`;if(seen.has(key))throw new Error('customer_forward_duplicate');seen.add(key);return key;};
  const knownProject=(v:unknown)=>{const id=financialId(v);if(!byProject.has(id))throw new Error('customer_forward_scope_mismatch');return id;};
  let receipts:CustomerForward['receipts']=s.plans?.status==='ready'?{future:0,overdue:0,unscheduled:0,undated:0,outstanding:0}:null;
  const contracts=new Map(business.contracts.map(c=>[c.id,c]));const found=new Set<string>();
  for(const r of rows(s,'plans')) {
    const id=financialId(r.id),c=contracts.get(id);
    if(!c||found.has(id)||r.customerId!==business.erpCustomerId||!['BillStatus.effective','BillStatus.closed'].includes(label(r.billStatus)))throw new Error('customer_forward_scope_mismatch');
    found.add(id);
    const currency=label(financialRow(r.currency).code).toUpperCase().replace(/^RMB$/,'CNY');
    if(currency!==business.currencyCode||financialAmount(r.originAmount)!==c.contractAmount||financialAmount(r.originReceiptAmount)!==c.receivedAmount)throw new Error('customer_forward_balance_mismatch');
    const items=list(r.arContractSettlementItems);
    if(r.arContractSettlementItemsCount!==undefined&&Number(r.arContractSettlementItemsCount)!==items.length)throw new Error('customer_forward_incomplete');
    let scheduled=0;
    for(const p of items) {
      const eventId=unique('receipt',p.id);
      if(optionalId(p.arContractId)!==null&&p.arContractId!==id)throw new Error('customer_forward_scope_mismatch');
      const projectId=optionalId(p.projectId);
      if(projectId&&!byProject.has(projectId))throw new Error('customer_forward_scope_mismatch');
      const amount=financialAmount(p.originAmount),received=financialAmount(p.originReceiptAmount);
      const remaining=Math.max(0,add(amount,-received)),date=forwardDate(p.settlementDate);
      receiptPlans.push({sequence:p.rowNo!=null&&Number.isFinite(Number(p.rowNo))?Number(p.rowNo):null,label:label(p.description),id:financialId(p.id),contractId:id,projectId,stageId:optionalId(p.projectStageId),date,amount,received,remaining});
      if(!remaining)continue;
      scheduled=add(scheduled,remaining);
      if(!date){receipts!.undated=add(receipts!.undated,remaining);continue;}
      if(date<asOfDate)receipts!.overdue=add(receipts!.overdue,remaining);else receipts!.future=add(receipts!.future,remaining);
      events.push({id:eventId,kind:'receipt',label:c.name||c.code||id,projectId,projectLabel:projectLabel(projectId),plannedStart:null,plannedFinish:date,actualStart:null,actualFinish:null,amount:remaining,contractId:id,stageId:optionalId(p.projectStageId),status:date<asOfDate?'计划逾期未收':'计划收款'});
    }
    const outstanding=Math.max(0,c.outstandingAmount);
    if(scheduled>outstanding+.01)throw new Error('customer_forward_balance_mismatch');
    receipts!.outstanding=add(receipts!.outstanding,outstanding);
    receipts!.unscheduled=add(receipts!.unscheduled,add(outstanding,-scheduled));
  }
  if(receipts&&found.size!==contracts.size)throw new Error('customer_forward_incomplete');
  const stageProjects=new Set<string>();
  for(const r of rows(s,'stages')) {
    const pid=knownProject(r.id),stages=list(r.stages);
    if(stageProjects.has(pid))throw new Error('customer_forward_duplicate');stageProjects.add(pid);
    if(!Number.isSafeInteger(r.stagesCount)||r.stagesCount!==stages.length)throw new Error('customer_forward_incomplete');
    for(const item of stages){if(item.projectId!==pid)throw new Error('customer_forward_scope_mismatch');
      const e:ForwardEvent={id:unique('stage',item.id),kind:'stage',label:label(item.name)||label(item.code)||financialId(item.id),projectId:pid,projectLabel:projectLabel(pid),plannedStart:forwardDate(item.planStartDate),plannedFinish:forwardDate(item.planEndDate),actualStart:forwardDate(item.startDate),actualFinish:forwardDate(item.endDate),amount:null,contractId:null,stageId:financialId(item.id),status:label(item.statusId)};
      if(e.plannedStart&&e.plannedFinish&&e.plannedFinish<e.plannedStart)throw new Error('customer_forward_date_invalid');events.push(e);
    }
  }
  if(s.stages?.status==='ready'&&stageProjects.size!==projects.length)throw new Error('customer_forward_incomplete');
  for(const r of rows(s,'tasks')) {
    const pid=knownProject(r.projectId); if(!['BillStatus.effective','BillStatus.closed'].includes(label(r.billStatus)))throw new Error('customer_forward_scope_mismatch');
    for(const item of list(r.tasks)) {
      if(item.projectId!==pid||item.scheduleId!==r.id)throw new Error('customer_forward_scope_mismatch');
      const e:ForwardEvent={id:unique('task',item.id),kind:'task',label:label(item.name)||label(item.code)||financialId(item.id),projectId:pid,projectLabel:projectLabel(pid),plannedStart:forwardDate(item.scheduledStart),plannedFinish:forwardDate(item.scheduledFinish),actualStart:forwardDate(item.actualStart),actualFinish:forwardDate(item.actualFinish),amount:null,contractId:null,stageId:optionalId(item.projectStageId),status:label(item.statusId)};
      events.push(e);
    }
  }
  let futureHours=0,hasFuture=false;
  for(const r of rows(s,'resources')) {
    knownProject(r.projectId);financialId(r.id);const days=list(r.days);let hours=0;
    for(const d of days){unique('resource-day',d.id);if(d.planId!==r.id)throw new Error('customer_forward_scope_mismatch');
      const h=financialAmount(d.hours),date=forwardDate(d.day);if(h<0||!date)throw new Error('customer_forward_resource_invalid');hours=add(hours,h);
      if(date>asOfDate){futureHours=add(futureHours,h);hasFuture=true;}
    }
    if(Math.abs(hours-financialAmount(r.assignHours))>.01)throw new Error('customer_forward_incomplete');
  }
  if(events.length>2000)throw new Error('customer_forward_limit_exceeded');
  // ProjectSchedule.tasks 是多态任务视图，也返回 ProjectStage 的同一 ERP ID；阶段专属事实优先。
  // 不能按名称去重，不同 ID 的同名任务仍需分别显示。
  const stageIds=new Set(events.filter(e=>e.kind==='stage').map(e=>e.stageId));
  const uniqueEvents=events.filter(e=>e.kind!=='task'||!stageIds.has(e.id.slice('task:'.length)));
  return {asOfDate,receiptPlans:s.plans?.status==='ready'?receiptPlans:undefined,events:uniqueEvents,receipts,sources:Object.fromEntries(Object.entries(s).map(([k,v])=>[k,v.status==='ready'?{status:'ready',count:v.rows.length}:v])),
    forecast:{futureHours:hasFuture?futureHours:null,remainingLaborCost:null,futureIncome:null,otherRemainingCost:null,surplus:null},notes:[
      '收款计划是现金预期，不是收入确认；日期已过且未收不自动顺延为未来回款。',
      '仅显示当前人员可见的计划；没有排期不代表交付不再需要投入。',
      '剩余人力成本需要逐日剩余工时 × 适用内部小时工价；资源报价、历史单价不直接代替工价。',
      '未来收入、其他剩余成本及共享归属未核定，不输出完整完工利润或资金净结余。',
    ]};
}
