import type { CustomerBusinessView } from './business-data.js';
import type { FinancialSource, FinancialSources, ProjectFinancial } from './customer-financial-data.js';
import { financialAmount, financialId, financialRow } from './customer-financial-data.js';
import { buildCustomerForward, forwardDate, type CustomerForward } from './customer-forward.js';
import { buildCustomerLabor } from './customer-labor-plan.js';
import { applyConferenceLaborSimulation } from './conference-labor-simulation.js';

import type { QiqiErpFieldSpec as ErpFieldSpec } from '@77-zhike/app-sdk/server';

type Source = (key: string, type: string, fields: readonly ErpFieldSpec[], criteria: string, variables?: Record<string, unknown>) => Promise<FinancialSource>;
const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
const active = 'billStatus in :activeStatuses';
const userRef={fieldName:'user',fields:['id']},rankRef={fieldName:'rank',fields:['id']};
/** 企企公开投影可能只返回引用对象；同时存在两种表示时必须一致，不按姓名补关联。 */
function reference(r:Record<string,unknown>,idKey:string,objectKey:string) {
  const id=r[idKey]==null?null:financialId(r[idKey]),nested=r[objectKey]==null?null:financialRow(r[objectKey]).id;
  const other=nested==null?null:financialId(nested);
  if(id&&other&&id!==other)throw new Error('customer_labor_reference_conflict');
  return id??other;
}

/** 只消费同一次授权回读的合同和项目范围，计划故障不拖垮已读取财务数据。 */
export async function readCustomerForward(business: CustomerBusinessView, projects: ProjectFinancial[], source: Source): Promise<CustomerForward> {
  const sources:FinancialSources={};
  const read=async(key:string,type:string,fields:readonly ErpFieldSpec[],criteria:string,variables:Record<string,unknown>={})=>{sources[key]=await source(`forward_${key}`,type,fields,criteria,variables);};
  const empty=(keys:string[])=>keys.forEach(k=>{sources[k]={status:'ready',rows:[]};});
  if(business.contracts.length) await read('plans','ArContract',[
    'id','customerId','billStatus','originAmount','originReceiptAmount','arContractSettlementItemsCount',
    {fieldName:'currency',fields:['code']},
    {fieldName:'arContractSettlementItems',fields:['id','arContractId','projectId','projectStageId','settlementDate','originAmount','originReceiptAmount','rowNo','description']},
  ],`id in :contractIds and customerId = :customerId and ${active}`,{
    contractIds:business.contracts.map(c=>financialId(c.id)),
    customerId:financialId(business.erpCustomerId),
    activeStatuses:ACTIVE_STATUSES,
  });
  else empty(['plans']);
  const ids=projects.map(p=>financialId(p.id));
  if(ids.length) {
  const projectVars={projectIds:ids,activeStatuses:ACTIVE_STATUSES};
  // Runner单次执行最多4条并发HTTPS；每批保留一个槽位，避免新增来源挤掉已有任务读取。
  await Promise.all([
    read('stages','Project',['id','stagesCount',{fieldName:'stages',fields:['id','code','name','projectId','planStartDate','planEndDate','startDate','endDate','statusId']}],'id in :projectIds',{projectIds:ids}),
    read('tasks','ProjectSchedule',['id','projectId','billStatus','tasksCount','scheduleTypeId','isChangeBill','baseBillId','changeVersion',
      {fieldName:'tasks',fields:['id','code','name','scheduleId','projectId','projectStageId','parentId','elementTypeId','isLeaf','assignmentsCount','workingHoursEffective','scheduledStart','scheduledFinish','actualStart','actualFinish','statusId',
        {fieldName:'assignments',fields:['id','taskId','userId',userRef,'projectRoleId','scheduledEnter','scheduledLeave','scheduledDuration','isDone']}]}],`projectId in :projectIds and ${active}`,projectVars),
    read('workTasks','WorkTask',['id','name','projectId','projectStageId','parentId','billStatus','srcObjectType','srcObjectId','assignmentsCount','workingHoursEffective','scheduledStart','scheduledFinish','actualStart','actualFinish','statusId',
      {fieldName:'assignments',fields:['id','taskId','userId',userRef,'scheduledEnter','scheduledLeave','scheduledDuration']}],`projectId in :projectIds and ${active}`,projectVars),
  ]);
  await Promise.all([
    read('laborProfiles','Project',['id','projectOrgId','convRateD2h','workCalendarId','membersCount',
      {fieldName:'members',fields:['id','projectId','projectStageId','userId',userRef,'rankId',rankRef,'projectRoleId']}],'id in :projectIds',{projectIds:ids}),
    // 新字段独立读取，ERP拒绝其公开访问时仍保留既有实际人工与财务来源。
    read('laborActual','TimesheetLine',['id','projectId','projectTaskId','indvRoleId',{fieldName:'indvRoleUser',fields:['id']},'indvRoleTypeId',{fieldName:'indvRoleType',fields:['id']},'rankId',rankRef,'projectRoleId','dateFrom','dateThru','hours','days','costRate','workCost',
      {fieldName:'timesheet',fields:['id','billStatus','costRateTypeId','code','billTypeId',{fieldName:'currency',fields:['code']}]}],'projectId in :projectIds and timesheet.billStatus in :activeStatuses',projectVars),
  ]);
  } else empty(['stages','tasks','workTasks','laborProfiles','laborActual']);
  // 嵌套资源投影可能不含日期，按已获权资源ID读取具体资源对象；不改取任务跨度，也不放大项目范围。
  for(const [key,type,sourceKey] of [['tasks','ProjectTaskAssignment','laborProjectResources'],['workTasks','WorkTaskAssignment','laborWorkResources']] as const){
    try {
      const allTasks:Record<string,unknown>[]=[];
      for(const k of ['tasks','workTasks']){const loaded=sources[k];if(loaded?.status!=='ready')continue;
        for(const r of loaded.rows){const ts=k==='tasks'?r.tasks:[r];if(Array.isArray(ts))allTasks.push(...ts.map(financialRow));}}
      const parents=new Set(allTasks.filter(t=>t.parentId).map(t=>financialId(t.parentId)));
      const executable=new Set(allTasks.filter(t=>t.elementTypeId!=='Stage'&&t.elementTypeId!=='ProjectStage'&&t.isLeaf!==false&&!parents.has(financialId(t.id))).map(t=>financialId(t.id)));
      const selected=sources[key];if(selected?.status!=='ready')throw new Error('customer_labor_resource_reference_unavailable');
      const expected=new Map<string,{taskId:string;value:Record<string,unknown>}>();
      for(const r of selected.rows){const tasks=key==='tasks'?r.tasks:[r];if(!Array.isArray(tasks))continue;
        for(const t of tasks){const task=financialRow(t);if(!executable.has(financialId(task.id))||task.statusId==='TaskStatus.done'||forwardDate(task.actualFinish))continue;
          if(!Array.isArray(task.assignments))continue;
          for(const raw of task.assignments){const a=financialRow(raw);if(forwardDate(a.scheduledEnter)&&forwardDate(a.scheduledLeave))continue;
            const id=financialId(a.id);if(expected.has(id))throw new Error('customer_labor_duplicate');expected.set(id,{taskId:financialId(task.id),value:a});}
        }
      }
      if(expected.size>200)throw new Error('customer_forward_limit_exceeded');
      if(!expected.size){empty([sourceKey]);continue;}
      await read(sourceKey,type,['id','taskId','userId',userRef,'scheduledEnter','scheduledLeave','scheduledDuration'],'id in :assignmentIds',{assignmentIds:[...expected.keys()]});
      const root=sources[sourceKey];if(root?.status!=='ready')continue;
      if(root.rows.length!==expected.size)throw new Error('customer_labor_resource_incomplete');
      const seen=new Set<string>();
      // 所有行通过核对后才合入，拒绝其他任务资源及重复ID，避免部分合法行掩盖整页错误。
      for(const r of root.rows){const id=financialId(r.id),original=expected.get(id);if(!original||seen.has(id)||r.taskId!==original.taskId)throw new Error('customer_labor_scope_mismatch');seen.add(id);
        const enter=forwardDate(r.scheduledEnter),leave=forwardDate(r.scheduledLeave);if(!enter||!leave||leave<enter)throw new Error('customer_labor_resource_dates_unavailable');
        const before=reference(original.value,'userId','user'),after=reference(r,'userId','user');if(before!==after)throw new Error('customer_labor_reference_conflict');}
      for(const r of root.rows){const original=expected.get(financialId(r.id))!.value;original.scheduledEnter=r.scheduledEnter;original.scheduledLeave=r.scheduledLeave;}
      console.warn('qiqi_labor_resource_projection',{objectType:type,count:root.rows.length,fields:Object.keys(root.rows[0]??{}).slice(0,20)});
    }catch(e){const code=e instanceof Error&&/^[a-z_]+$/.test(e.message)?e.message:'customer_labor_resource_reference_invalid';sources[sourceKey]={status:'unavailable',code};console.warn('qiqi_labor_resource_source_unavailable',{objectType:type,code});}
  }
  // 日历也只来自可信项目引用。完整读取该日历规则，沿用来源分页门禁；不能只读基础周规则而漏掉调休/假日。
  try {
    const calendarIds=new Set<string>();
    const profiles=sources.laborProfiles;
    if(profiles?.status!=='ready')throw new Error('customer_labor_calendar_reference_unavailable');
    for(const p of profiles.rows)if(p.workCalendarId)calendarIds.add(financialId(p.workCalendarId));
    if(calendarIds.size>20)throw new Error('customer_forward_limit_exceeded');
    if(calendarIds.size)await Promise.all([
      read('laborCalendars','WorkCalendar',['id','name','disabledTime'],'id in :calendarIds',{calendarIds:[...calendarIds]}),
      read('laborCalendarRules','WorkCalendarItem',['id','calendarId','isBasic','startDate','endDate','rruleExpr','hours','priority','workdayTypeId'],'calendarId in :calendarIds',{calendarIds:[...calendarIds]}),
    ]);else empty(['laborCalendars','laborCalendarRules']);
  }catch(e){
    const code=e instanceof Error&&/^[a-z_]+$/.test(e.message)?e.message:'customer_labor_calendar_reference_invalid';
    for(const key of ['laborCalendars','laborCalendarRules'])sources[key]={status:'unavailable',code};
  }
  // 人员与工价查询只来自服务器已获权任务/项目引用，不读取整个企业人员表。
  try {
  const userIds=new Set<string>();let assignmentFields:string[]=[];
  for(const key of ['tasks','workTasks']){
    const selected=sources[key];if(selected?.status!=='ready')continue;
    for(const r of selected.rows){const ts=key==='tasks'?r.tasks:[r];if(!Array.isArray(ts))continue;
      for(const task of ts){if(!task||typeof task!=='object'||!Array.isArray(task.assignments))continue;
        for(const a of task.assignments){if(a&&typeof a==='object'){if(!assignmentFields.length)assignmentFields=Object.keys(a).slice(0,30);a.userId=reference(a,'userId','user');if(a.userId)userIds.add(financialId(a.userId));}}}
    }
  }
  const actualSource=sources.laborActual;if(actualSource?.status==='ready')for(const a of actualSource.rows){a.indvRoleId=reference(a,'indvRoleId','indvRoleUser');a.indvRoleTypeId=reference(a,'indvRoleTypeId','indvRoleType');if(a.indvRoleTypeId==='User'&&a.indvRoleId)userIds.add(financialId(a.indvRoleId));}
  if(userIds.size>200)throw new Error('customer_forward_limit_exceeded');
  if(userIds.size)await read('laborUsers','User',['id','name','rankId',rankRef],'id in :userIds',{userIds:[...userIds]});else empty(['laborUsers']);
  const rankIds=new Set<string>();
  const seenUsers=new Set<string>();
  const users=sources.laborUsers;if(users?.status==='ready')for(const u of users.rows){const id=financialId(u.id);if(!userIds.has(id)||seenUsers.has(id))throw new Error('customer_labor_scope_mismatch');seenUsers.add(id);u.rankId=reference(u,'rankId','rank');if(u.rankId)rankIds.add(financialId(u.rankId));}
  const profiles=sources.laborProfiles;if(profiles?.status==='ready')for(const p of profiles.rows){if(!Array.isArray(p.members))continue;
    for(const m of p.members)if(m&&typeof m==='object'){m.userId=reference(m,'userId','user');m.rankId=reference(m,'rankId','rank');if(m.rankId)rankIds.add(financialId(m.rankId));}}
  const actual=sources.laborActual;if(actual?.status==='ready')for(const a of actual.rows){a.indvRoleId=reference(a,'indvRoleId','indvRoleUser');a.indvRoleTypeId=reference(a,'indvRoleTypeId','indvRoleType');a.rankId=reference(a,'rankId','rank');}
  if(rankIds.size>100)throw new Error('customer_forward_limit_exceeded');
  if(rankIds.size)await read('laborRanks','Rank',['id','name','isDisabled','laborCostHour','laborCostDay'],'id in :rankIds',{rankIds:[...rankIds]});else empty(['laborRanks']);
  // 当前任务资源直接引用User，无需再读资源池；offerPrices不作为内部成本价。
  console.warn('qiqi_labor_reference_projection',{personCount:userIds.size,rankCount:rankIds.size,assignmentFields});
  }catch(e){
    const code=e instanceof Error&&/^[a-z_]+$/.test(e.message)?e.message:'customer_labor_reference_invalid';
    for(const key of ['laborUsers','laborRanks'])sources[key]={status:'unavailable',code};
    console.warn('qiqi_customer_labor_reference_invalid',{code});
  }
  const formats:Record<string,string>={};
  for(const [key,field,date] of [['plans','arContractSettlementItems','settlementDate'],['stages','stages','planEndDate'],['tasks','tasks','scheduledFinish']] as const) {
    const selected=sources[key];if(selected?.status!=='ready')continue;
    const child=selected.rows[0]?.[field];
    formats[key]=Array.isArray(child)&&child[0]&&typeof child[0]==='object'?typeof child[0][date]:'empty';
  }
  console.warn('qiqi_customer_forward_date_formats',formats);
  // 按模块校验，坏计划不计零、不污染其他模块；完整组合最后复验。
  for(const [key,selected] of Object.entries(sources)) {
    if(selected.status!=='ready')continue;
    const isolated:FinancialSources=Object.fromEntries(Object.keys(sources).map(k=>[k,k===key?selected:{status:'unavailable',code:'not_selected'}]));
    try {buildCustomerForward({business,projects,sources:isolated});}
    catch(e){const code=e instanceof Error&&/^customer_forward_[a-z_]+$/.test(e.message)?e.message:'customer_forward_source_invalid';
      sources[key]={status:'unavailable',code};console.warn('qiqi_customer_forward_source_invalid',{key,code});}
  }
  const result=buildCustomerForward({business,projects,sources});
  const projectScope=new Set(projects.map(p=>p.id)),people=new Map((sources.laborUsers?.status==='ready'?sources.laborUsers.rows:[]).map(r=>[financialId(r.id),String(r.name||'人员资料未提供')]));
  try {if(sources.laborActual?.status==='ready')result.actualLabor=sources.laborActual.rows.map(r=>{
    const parent=financialRow(r.timesheet),pid=financialId(r.projectId);if(!projectScope.has(pid)||!['BillStatus.effective','BillStatus.closed'].includes(String(parent.billStatus)))throw new Error('customer_labor_scope_mismatch');
    const person=r.indvRoleTypeId==='User'&&r.indvRoleId?financialId(r.indvRoleId):null;
    return {id:financialId(r.id),projectId:pid,taskId:r.projectTaskId?financialId(r.projectTaskId):null,personId:person,personLabel:person?people.get(person)??'人员资料未提供':'未归属人员',hours:financialAmount(r.hours),cost:financialAmount(r.workCost),currencyCode:String(financialRow(parent.currency).code).toUpperCase().replace(/^RMB$/,'CNY'),date:forwardDate(r.dateThru),dateFrom:forwardDate(r.dateFrom),dateThru:forwardDate(r.dateThru),documentId:financialId(parent.id),code:String(parent.code||parent.id),billTypeId:parent.billTypeId?financialId(parent.billTypeId):null};
  }).filter(r=>r.date!==null&&r.date<=result.asOfDate);
  }catch{result.sources.laborActual={status:'unavailable',code:'customer_labor_actual_invalid'};}

  if(sources.tasks?.status==='ready'&&sources.workTasks?.status==='ready')try {
    for(const r of sources.tasks.rows)if(!Array.isArray(r.tasks)||r.tasksCount!==r.tasks.length)throw new Error('customer_forward_incomplete');
    const all=[...sources.tasks.rows.flatMap(r=>Array.isArray(r.tasks)?r.tasks.map(financialRow):[]),...sources.workTasks.rows];
    for(const r of all){if(!projectScope.has(financialId(r.projectId)))throw new Error('customer_forward_scope_mismatch');
      const start=forwardDate(r.scheduledStart),finish=forwardDate(r.scheduledFinish),actualStart=forwardDate(r.actualStart),actualFinish=forwardDate(r.actualFinish);
      if((start&&finish&&finish<start)||(actualStart&&actualFinish&&actualFinish<actualStart))throw new Error('customer_forward_date_invalid');}
    const parents=new Set(all.filter(r=>r.parentId).map(r=>String(r.parentId)));
    result.executionTasks=[...new Map(all.filter(r=>r.elementTypeId!=='Stage'&&r.elementTypeId!=='ProjectStage'&&r.isLeaf!==false&&!parents.has(String(r.id))).map(r=>[financialId(r.id),r])).values()].map(r=>({id:financialId(r.id),projectId:financialId(r.projectId),label:String(r.name||r.code||r.id),done:r.billStatus==='BillStatus.closed'||r.statusId==='TaskStatus.done'||Boolean(forwardDate(r.actualFinish)),plannedStart:forwardDate(r.scheduledStart),plannedFinish:forwardDate(r.scheduledFinish),actualStart:forwardDate(r.actualStart),actualFinish:forwardDate(r.actualFinish),status:String(r.statusId||'')}));
  }catch{result.sources.tasks={status:'unavailable',code:'customer_forward_execution_invalid'};}

  try {
    // 历史投入人员用于明细展示；未来估算只消费当前任务直接引用的人员与职级。
    const assignedPeople=new Set<string>();
    for(const key of ['tasks','workTasks']){const loaded=sources[key];if(loaded?.status!=='ready')continue;for(const parent of loaded.rows){const tasks=key==='tasks'?parent.tasks:[parent];if(!Array.isArray(tasks))continue;for(const task of tasks)if(Array.isArray(task.assignments))for(const a of task.assignments)if(a.userId)assignedPeople.add(financialId(a.userId));}}
    const estimates:FinancialSources={...sources};
    if(sources.laborUsers?.status==='ready')estimates.laborUsers={status:'ready',rows:sources.laborUsers.rows.filter(r=>assignedPeople.has(financialId(r.id)))};
    const rankIds=new Set<string>();
    const selectedUsers=estimates.laborUsers;if(selectedUsers?.status==='ready')for(const u of selectedUsers.rows)if(u.rankId)rankIds.add(financialId(u.rankId));
    const profiles=sources.laborProfiles;if(profiles?.status==='ready')for(const p of profiles.rows)if(Array.isArray(p.members))for(const m of p.members)if(m.rankId)rankIds.add(financialId(m.rankId));
    if(sources.laborRanks?.status==='ready')estimates.laborRanks={status:'ready',rows:sources.laborRanks.rows.filter(r=>rankIds.has(financialId(r.id)))};
    result.labor=buildCustomerLabor({projects,sources:estimates,asOfDate:result.asOfDate,currencyCode:business.currencyCode});
    result.labor=applyConferenceLaborSimulation(business,projects,estimates,result.labor);
    result.forecast.futureHours=result.labor.remainingHours;
    result.forecast.remainingLaborCost=result.labor.remainingCost;
  } catch(e){const code=e instanceof Error&&/^customer_labor_[a-z_]+$/.test(e.message)?e.message:'customer_labor_source_invalid';
    console.warn('qiqi_customer_labor_source_invalid',{code});
    result.labor={asOfDate:result.asOfDate,currencyCode:business.currencyCode,basis:'rank_full_time_estimate',remainingHours:null,remainingCost:null,knownRemainingCost:0,projects:[],issues:['任务资源返回未通过归属或完整度核对，剩余人力待估']};
  }
  result.notes=result.notes.filter(n=>!n.startsWith('剩余人力成本需要'));
  if(result.labor?.projects.some(p=>p.simulation))result.notes.push('大会指定项目按周一至周五每天8小时、不计节假日估算；实际工时与历史成本取ERP。');
  result.notes.push('剩余人工按资源工期，缺工期时按项目工作日历作全时计划估算（含假日、调休），扣除同任务同人员实际工时，再按标准工价测算；不是完整剩余交付成本。');
  console.warn('qiqi_customer_forward_ready',{recordId:business.recordId,eventCount:result.events.length,plansReady:result.receipts!==null,
    unavailableCount:Object.values(result.sources).filter(s=>s.status!=='ready').length});
  return result;
}
