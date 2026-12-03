import { financialAmount, financialId, financialRow, type FinancialSources, type ProjectFinancial } from './customer-financial-data.js';
import { forwardDate } from './customer-forward.js';
import { calendarPlanHours } from './customer-work-calendar.js';

export type TaskLaborEstimate = {
  taskId: string; taskLabel: string; projectId: string; projectLabel: string;
  personId: string | null; personLabel: string;
  /** 明确资源工期，或已核定项目日历下全时估算的计划人小时。 */
  plannedHours: number | null; actualHours: number | null; remainingHours: number | null;
  /** 日历估算不表示实际资源利用率，必须向用户披露估算来源。 */
  quantityBasis?: 'resource_duration' | 'calendar_full_time';
  /** 当前职级标准工价，历史快照仅核对计价单位/币种，不作为未来价。 */
  rate: number | null; rateUnit: 'hour' | 'day' | null; currencyCode: string | null;
  remainingCost: number | null; issues: string[];
};
export type ProjectLaborEstimate = { projectId: string; projectLabel: string; shared: boolean;
  /** 临时演示来源；仅剩余人工为模拟，实际工时与历史成本仍取ERP。 */
  simulation?: { label: '大会工作日估算'; snapshotDate: string };
  remainingHours: number | null; remainingCost: number | null; issues: string[]; rows: TaskLaborEstimate[] };
export type CustomerLaborEstimate = {
  asOfDate: string; currencyCode: string; basis: 'rank_full_time_estimate';
  /** 所有可信项目量/工价/归属完整才返回客户合计；已核定部分单独披露。 */
  remainingHours: number | null; remainingCost: number | null; knownRemainingCost: number;
  projects: ProjectLaborEstimate[]; issues: string[];
};
const text=(v:unknown)=>typeof v==='string'?v.trim().slice(0,160):'';
const optionalId=(v:unknown)=>v==null||v===''?null:financialId(v);
const ready=(s:FinancialSources,k:string)=>s[k]?.status==='ready';
const rows=(s:FinancialSources,k:string)=>s[k]?.status==='ready'?s[k].rows:[];
const sum=(a:number,b:number)=>financialAmount(a+b);
const active=(v:unknown)=>['BillStatus.effective','BillStatus.closed'].includes(text(v));
const done=(r:Record<string,unknown>)=>r.billStatus==='BillStatus.closed'||r.statusId==='TaskStatus.done'||Boolean(forwardDate(r.actualFinish));
const list=(v:unknown,count:unknown)=>{
  if(!Array.isArray(v)||v.length>1000||!Number.isSafeInteger(count)||count!==v.length)throw new Error('customer_labor_child_incomplete');
  return v.map(financialRow);
};
const optionalNumber=(v:unknown)=>v==null?null:financialAmount(v);
const currency=(r:Record<string,unknown>)=>text(financialRow(r.currency).code).toUpperCase().replace(/^RMB$/,'CNY');

/** 私有计划估算只消费同一次客户授权读取的来源；不接受浏览器传入人员、工价或项目。 */
export function buildCustomerLabor({projects,sources:s,asOfDate,currencyCode}:{projects:Pick<ProjectFinancial,'id'|'label'|'shared'|'ownershipUnknown'>[];sources:FinancialSources;asOfDate:string;currencyCode:string}):CustomerLaborEstimate {
  forwardDate(asOfDate);
  const projectMap=new Map(projects.map(p=>[p.id,p]));
  const scoped=(id:unknown)=>{const p=projectMap.get(financialId(id));if(!p)throw new Error('customer_labor_scope_mismatch');return p;};
  const profiles=new Map<string,Record<string,unknown>>(),members=new Map<string,Record<string,unknown>[]>();
  for(const r of rows(s,'laborProfiles')){
    const id=scoped(r.id).id;if(profiles.has(id))throw new Error('customer_labor_duplicate');profiles.set(id,r);
    const m=list(r.members,r.membersCount);for(const a of m){financialId(a.id);if(a.projectId!==id)throw new Error('customer_labor_scope_mismatch');}
    members.set(id,m);
  }
  if(ready(s,'laborProfiles')&&profiles.size!==projects.length)throw new Error('customer_labor_project_incomplete');
  const calendarIds=new Set([...profiles.values()].filter(r=>r.workCalendarId).map(r=>financialId(r.workCalendarId)));
  const seenCalendars=new Set<string>(),seenRules=new Set<string>();
  for(const r of rows(s,'laborCalendars')){const id=financialId(r.id);if(!calendarIds.has(id)||seenCalendars.has(id))throw new Error('customer_labor_scope_mismatch');seenCalendars.add(id);}
  for(const r of rows(s,'laborCalendarRules')){const id=financialId(r.id);if(!calendarIds.has(financialId(r.calendarId))||seenRules.has(id))throw new Error('customer_labor_scope_mismatch');seenRules.add(id);}
  const tasks=new Map<string,Record<string,unknown>[]>(),plans=new Map<string,Record<string,unknown>[]>();
  const taskIds=new Set<string>(),assignmentIds=new Set<string>();
  const peopleScope=new Set<string>();
  const addTask=(t:Record<string,unknown>,pid:string,schedule:string|null)=>{
    const id=financialId(t.id);if(t.projectId!==pid||(schedule&&t.scheduleId!==schedule))throw new Error('customer_labor_scope_mismatch');
    if(taskIds.has(id))throw new Error('customer_labor_duplicate_task');taskIds.add(id);
    const allocations=list(t.assignments,t.assignmentsCount);
    for(const a of allocations){const aid=financialId(a.id);if(assignmentIds.has(aid))throw new Error('customer_labor_duplicate');assignmentIds.add(aid);
      if(a.taskId!==id)throw new Error('customer_labor_scope_mismatch');const user=optionalId(a.userId);if(user)peopleScope.add(user);}
    const bucket=tasks.get(pid)??[];bucket.push(t);tasks.set(pid,bucket);
  };
  const planIds=new Set<string>();
  for(const r of rows(s,'tasks')){
    const pid=scoped(r.projectId).id,id=financialId(r.id);if(!active(r.billStatus))throw new Error('customer_labor_scope_mismatch');
    if(planIds.has(id))throw new Error('customer_labor_duplicate');planIds.add(id);
    const bucket=plans.get(pid)??[];bucket.push(r);plans.set(pid,bucket);
    const ts=list(r.tasks,r.tasksCount);for(const t of ts)addTask(t,pid,id);
  }
  for(const r of rows(s,'workTasks')){
    const pid=scoped(r.projectId).id;if(!active(r.billStatus))throw new Error('customer_labor_scope_mismatch');addTask(r,pid,null);
  }
  const users=new Map<string,Record<string,unknown>>();
  for(const r of rows(s,'laborUsers')){const id=financialId(r.id);if(!peopleScope.has(id)||users.has(id))throw new Error('customer_labor_scope_mismatch');users.set(id,r);}
  const rankScope=new Set<string>();
  for(const ms of members.values())for(const m of ms){const id=optionalId(m.rankId);if(id)rankScope.add(id);}
  for(const u of users.values()){const id=optionalId(u.rankId);if(id)rankScope.add(id);}
  const ranks=new Map<string,Record<string,unknown>>();
  for(const r of rows(s,'laborRanks')){const id=financialId(r.id);if(!rankScope.has(id)||ranks.has(id))throw new Error('customer_labor_scope_mismatch');ranks.set(id,r);}
  const actual=rows(s,'laborActual');const actualIds=new Set<string>();
  for(const r of actual){scoped(r.projectId);const id=financialId(r.id);if(actualIds.has(id))throw new Error('customer_labor_duplicate');actualIds.add(id);
    if(!active(financialRow(r.timesheet).billStatus))throw new Error('customer_labor_scope_mismatch');}
  const required=['laborProfiles','tasks','workTasks','laborUsers','laborActual'];
  const unavailable=required.filter(k=>!ready(s,k)).map(k=>`来源未完成：${k}`);
  const results:ProjectLaborEstimate[]=[];
  for(const p of projects){
    const issues=[...unavailable],output:TaskLaborEstimate[]=[];const profile=profiles.get(p.id);
    const ps=plans.get(p.id)??[];
    // 生效原单可以有变更版本和自指base；拒绝变更副本与多原单，不能因版本号递增丢掉现行计划。
    if(ps.length>1||ps.some(r=>r.isChangeBill!==false||(r.baseBillId&&r.baseBillId!==r.id)))issues.push('计划并存或变更关系待核实');
    const all=tasks.get(p.id)??[],parents=new Set(all.map(t=>optionalId(t.parentId)).filter((id):id is string=>id!==null));
    const executable=all.filter(t=>t.elementTypeId!=='Stage'&&t.elementTypeId!=='ProjectStage'&&t.isLeaf!==false&&!parents.has(financialId(t.id)));
    if(!executable.length)issues.push('尚未取得完整的执行任务资源计划');
    const conv=profile?optionalNumber(profile.convRateD2h):null;
    if(conv===null||conv<=0||conv>24)issues.push('人天换算率待核实');
    for(const t of executable){
      const tid=financialId(t.id),taskLabel=text(t.name)||text(t.code)||tid;
      const allocations=Array.isArray(t.assignments)?t.assignments.map(financialRow):[];
      const finished=done(t);
      if(!allocations.length&&!finished)issues.push(`${taskLabel}缺少资源安排`);
      const matched=actual.filter(r=>r.projectId===p.id&&r.projectTaskId===tid);
      const actualTaskHours=matched.filter(r=>{const d=forwardDate(r.dateThru);return Boolean(d&&d<=asOfDate);}).reduce((n,r)=>sum(n,financialAmount(r.hours)),0);
      const effective=optionalNumber(t.workingHoursEffective);
      const taskIssues:string[]=[];
      if(!finished&&(effective===null||Math.abs(effective-actualTaskHours)>.01))taskIssues.push('任务生效工时与实际明细匹配待核实');
      const ts=forwardDate(t.scheduledStart),te=forwardDate(t.scheduledFinish);
      if(!ts||!te||te<ts)taskIssues.push('任务日期待核实');
      if(t.srcObjectId&&taskIds.has(text(t.srcObjectId)))taskIssues.push('快捷任务与项目计划来源可能重叠');
      for(const a of allocations){
        const userId=optionalId(a.userId),user=userId?users.get(userId):undefined;
        const row:TaskLaborEstimate={taskId:tid,taskLabel,projectId:p.id,projectLabel:p.label,personId:userId,personLabel:text(user?.name)||'人员资料待核实',plannedHours:null,actualHours:null,remainingHours:null,rate:null,rateUnit:null,currencyCode:null,remainingCost:null,issues:[...taskIssues]};
        if(finished){
          const past=matched.filter(r=>r.indvRoleId===userId&&r.indvRoleTypeId==='User'&&Boolean(forwardDate(r.dateThru)&&forwardDate(r.dateThru)!<=asOfDate));
          row.actualHours=userId&&ready(s,'laborActual')&&effective!==null&&Math.abs(effective-actualTaskHours)<=.01?past.reduce((n,r)=>sum(n,financialAmount(r.hours)),0):null;
          const days=optionalNumber(a.scheduledDuration);if(days!==null&&days>0&&conv!==null&&conv>0){row.plannedHours=financialAmount(days*conv);row.quantityBasis='resource_duration';}
          row.remainingHours=0;row.remainingCost=0;output.push(row);continue;
        }
        if(!userId||!user)row.issues.push('当前人员身份或权限待核实');
        if(allocations.filter(x=>x.userId===userId).length>1)row.issues.push('同任务人员存在多段资源安排，须合并核定后扣除实际工时');
        const duration=optionalNumber(a.scheduledDuration),enter=forwardDate(a.scheduledEnter),leave=forwardDate(a.scheduledLeave);
        if(!enter||!leave||leave<enter||!ts||!te||enter<ts||leave>te)row.issues.push('资源进入离开日期未维护完整');
        // 全时资源工期不能超过所在日历区间；这里只做上限核对，不从日期跨度生成投入量。
        if(duration!==null&&enter&&leave&&duration>(Date.parse(`${leave}T00:00:00Z`)-Date.parse(`${enter}T00:00:00Z`))/86400000+1)row.issues.push('资源工期超过进入离开区间，投入数量待核实');
        const own=matched.filter(r=>r.indvRoleId===userId&&r.indvRoleTypeId==='User');
        if(matched.some(r=>r.indvRoleTypeId!=='User'||!allocations.some(x=>x.userId===r.indvRoleId)))row.issues.push('实际工时未完整对应计划人员');
        for(const r of own){const from=forwardDate(r.dateFrom),thru=forwardDate(r.dateThru);if(!from||!thru||thru<from||(from<=asOfDate&&thru>asOfDate))row.issues.push('实际工时日期缺失或跨越统计截点');}
        const ownBefore=own.filter(r=>Boolean(forwardDate(r.dateThru)&&forwardDate(r.dateThru)!<=asOfDate));
        row.actualHours=userId?ownBefore.reduce((n,r)=>sum(n,financialAmount(r.hours)),0):null;
        // 无任务关联且处于同一计划期间的实际工时不能随意扣到某个人，也不能当作尚未发生。
        if(actual.some(r=>r.projectId===p.id&&!r.projectTaskId&&r.indvRoleId===userId&&forwardDate(r.dateFrom)&&forwardDate(r.dateThru)&&ts&&te&&forwardDate(r.dateFrom)!<=asOfDate&&forwardDate(r.dateFrom)!<=te&&forwardDate(r.dateThru)!>=ts))row.issues.push('同期实际工时缺少任务关联');
        if(duration!==null&&duration>0&&conv!==null&&conv>0){row.plannedHours=financialAmount(duration*conv);row.quantityBasis='resource_duration';}
        else if(enter&&leave&&leave>=enter){
          const calendarId=optionalId(profile?.workCalendarId);
          if(!calendarId)row.issues.push('项目未指定可核定工作日历');
          else try {row.plannedHours=calendarPlanHours(s,calendarId,enter,leave);row.quantityBasis='calendar_full_time';}
          catch(e){row.issues.push(e instanceof Error?e.message:'工作日历估算待核实');}
        }
        if(row.plannedHours!==null&&row.actualHours!==null){
          if(row.actualHours<0||row.actualHours>row.plannedHours+.01)row.issues.push('实际投入已超计划，剩余量需重新估计');
          else row.remainingHours=financialAmount(row.plannedHours-row.actualHours);}
        if(row.issues.length)row.remainingHours=null;
        const candidates=(members.get(p.id)??[]).filter(m=>m.userId===userId&&(!m.projectStageId||m.projectStageId===t.projectStageId)&&(!a.projectRoleId||m.projectRoleId===a.projectRoleId));
        const ids=[...new Set(candidates.map(m=>optionalId(m.rankId)).filter((id):id is string=>id!==null))];
        if(ids.length>1)row.issues.push('项目人员存在多个适用职级');
        const rankId=ids.length===1?ids[0]:!a.projectRoleId?optionalId(user?.rankId):null;
        const rank=rankId?ranks.get(rankId):undefined;
        if(!rank||rank.isDisabled===true)row.issues.push('项目职级及标准工价待核实');
        if(rank){
          const hour=optionalNumber(rank.laborCostHour),daily=optionalNumber(rank.laborCostDay);
          const anchors=actual.filter(r=>r.projectId===p.id&&(r.indvRoleId===userId||r.rankId===rankId)&&Boolean(forwardDate(r.dateThru)&&forwardDate(r.dateThru)!<=asOfDate));
          const valid=anchors.filter(r=>{const parent=financialRow(r.timesheet),rate=optionalNumber(r.costRate),hours=financialAmount(r.hours),cost=financialAmount(r.workCost);
            const dailyQuantity=optionalNumber(r.days);
            return r.indvRoleTypeId==='User'&&hours>0&&rate!==null&&rate>0&&
              ((parent.costRateTypeId==='WorkCostRateType.hourly'&&hour!==null&&rate===hour&&Math.abs(cost-financialAmount(hours*rate))<=.01)||
                (parent.costRateTypeId==='WorkCostRateType.daily'&&daily!==null&&rate===daily&&dailyQuantity!==null&&Math.abs(cost-financialAmount(dailyQuantity*rate))<=.01));});
          const contexts=[...new Set(valid.map(r=>`${financialRow(r.timesheet).costRateTypeId}:${currency(financialRow(r.timesheet))}`))];
          if(contexts.length!==1)row.issues.push('标准工价的适用单位或币种尚未核定');
          else {const [unit,code]=contexts[0]!.split(':');row.rateUnit=unit==='WorkCostRateType.hourly'?'hour':'day';row.rate=row.rateUnit==='hour'?hour:daily;row.currencyCode=code!;
            if(code!==currencyCode)row.issues.push('标准工价币种与客户观察币种不一致');
            if(ownBefore.some(r=>optionalNumber(r.costRate)!==row.rate||financialRow(r.timesheet).costRateTypeId!==unit))row.issues.push('该任务实际取价与职级标准价不一致');}
        }
        if(row.issues.length===0&&row.remainingHours!==null&&row.rate!==null&&row.rate>0&&conv!==null){
          row.remainingCost=financialAmount((row.rateUnit==='day'?row.remainingHours/conv:row.remainingHours)*row.rate);
        }
        output.push(row);
      }
    }
    if(output.length>1000)throw new Error('customer_labor_limit_exceeded');
    const invalid=issues.length>0||output.some(r=>r.remainingHours===null);
    results.push({projectId:p.id,projectLabel:p.label,shared:p.shared||p.ownershipUnknown,
      remainingHours:invalid?null:output.reduce((n,r)=>sum(n,r.remainingHours!),0),
      remainingCost:invalid||output.some(r=>r.remainingCost===null)?null:output.reduce((n,r)=>sum(n,r.remainingCost!),0),issues:[...new Set(issues)],rows:output});
  }
  const ambiguous=results.some(p=>p.shared);const hoursComplete=results.length>0&&!ambiguous&&results.every(p=>p.remainingHours!==null);
  const costComplete=hoursComplete&&results.every(p=>p.remainingCost!==null);
  return {asOfDate,currencyCode,basis:'rank_full_time_estimate',remainingHours:hoursComplete?results.reduce((n,p)=>sum(n,p.remainingHours!),0):null,
    remainingCost:costComplete?results.reduce((n,p)=>sum(n,p.remainingCost!),0):null,
    knownRemainingCost:results.filter(p=>!p.shared&&p.remainingCost!==null).reduce((n,p)=>sum(n,p.remainingCost!),0),projects:results,
    issues:ambiguous?['共享项目未核定客户分摊，客户完整剩余人力待估']:[]};
}
