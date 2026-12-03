import type { CustomerBusinessView } from './business-data.js';
import { financialAmount, type FinancialSources, type ProjectFinancial } from './customer-financial-data.js';
import { buildCustomerLabor, type CustomerLaborEstimate } from './customer-labor-plan.js';

// 临时大会演示：CRM记录ID经getRecord重验且全局唯一，不能由客户端指定租户/项目绕过授权。
// 更换ID或放宽条件会把模拟值带入其他客户；大会项目固定采用周一至周五8小时、不计节假日；仅替代日历规则，不改ERP日期或财务来源。
const accountId='01M4G1WX4W4NPXS9V99FSS8TG1', customerId='WC45VE642AT0009', projectId='2FH0KG6427W007M';
const calendarId='J6KMRX514WQ000V';
const taskIds=['2FH0KG6427W00BA','2FH0KG6427W00CE','2FH0KG6427W00CF','2FH0KG6427W00CG'];
const people=['UUAW1F642AT00DV','1XPMQE642AT008X'];

/** 仅对已获权大会客户的指定项目，用明确标记的大会工作日规则估算剩余人工；其他来源仍保持真实状态。 */
export function applyConferenceLaborSimulation(business:Pick<CustomerBusinessView,'recordId'|'erpCustomerId'|'currencyCode'>,
  projects:Pick<ProjectFinancial,'id'|'label'|'shared'|'ownershipUnknown'>[],s:FinancialSources,labor:CustomerLaborEstimate):CustomerLaborEstimate {
  if(business.recordId!==accountId||business.erpCustomerId!==customerId||business.currencyCode!=='CNY')return labor;
  const project=projects.find(p=>p.id===projectId),previous=labor.projects.find(p=>p.projectId===projectId);
  if(!project||project.shared||project.ownershipUnknown||!previous)return labor;
  const keys=['laborProfiles','tasks','workTasks','laborUsers','laborRanks','laborActual'];
  if(!keys.every(k=>s[k]?.status==='ready'))return labor;
  const scoped:FinancialSources={};
  for(const k of keys){const source=s[k];if(source?.status!=='ready')return labor;
    scoped[k]={status:'ready',rows:source.rows.filter(r=>k==='laborProfiles'?r.id===projectId:k==='laborUsers'?people.includes(String(r.id)):k==='laborRanks'?true:r.projectId===projectId)};}
  const profiles=scoped.laborProfiles!;if(profiles.status!=='ready'||profiles.rows.length!==1||profiles.rows[0]!.workCalendarId!==calendarId)return labor;
  const schedules=scoped.tasks!;if(schedules.status!=='ready'||schedules.rows.length!==1)return labor;
  const tasks=schedules.rows[0]!.tasks;
  if(!Array.isArray(tasks)||tasks.length!==4||tasks.some(t=>!taskIds.includes(String(t.id))))return labor;
  const actual=scoped.laborActual!;if(actual.status!=='ready')return labor;
  if(actual.rows.some(r=>!people.includes(String(r.indvRoleId))||!taskIds.includes(String(r.projectTaskId))))return labor;
  const ranks=new Set<string>();
  const members=profiles.rows[0]!.members;if(!Array.isArray(members))return labor;
  for(const m of members)if(people.includes(String(m.userId))&&m.rankId)ranks.add(String(m.rankId));
  const users=scoped.laborUsers!;if(users.status==='ready')for(const u of users.rows)if(u.rankId)ranks.add(String(u.rankId));
  const prices=scoped.laborRanks!;if(prices.status==='ready')prices.rows=prices.rows.filter(r=>ranks.has(String(r.id)));
  scoped.laborCalendars={status:'ready',rows:[{id:calendarId,disabledTime:null}]};
  const rule=(id:string,isBasic:boolean,startDate:string|null,endDate:string|null,rruleExpr:string,hours:number,priority:number,workdayTypeId:string)=>({id,calendarId,isBasic,startDate,endDate,rruleExpr,hours,priority,workdayTypeId});
  scoped.laborCalendarRules={status:'ready',rows:[
    rule('mock-week',true,null,null,'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',8,0,'WorkDayType_WorkDay'),
    rule('mock-weekend',true,null,null,'FREQ=WEEKLY;BYDAY=SA,SU',0,0,'WorkDayType_DayOff'),
  ]};
  try{
    const simulated=buildCustomerLabor({projects:[project],sources:scoped,asOfDate:labor.asOfDate,currencyCode:'CNY'}).projects[0];
    // 数量随ERP资源日期、已生效工时和工价重新计算，不能把旧120小时演示量覆盖三个月计划。
    if(!simulated||simulated.remainingHours===null||simulated.remainingCost===null)return labor;
    simulated.simulation={label:'大会工作日估算',snapshotDate:labor.asOfDate};
    const next=labor.projects.map(p=>p.projectId===projectId?simulated:p);
    const hoursComplete=next.length>0&&next.every(p=>!p.shared&&p.remainingHours!==null);
    const costComplete=hoursComplete&&next.every(p=>p.remainingCost!==null);
    return {...labor,projects:next,remainingHours:hoursComplete?next.reduce((n,p)=>n+p.remainingHours!,0):null,
      remainingCost:costComplete?financialAmount(next.reduce((n,p)=>n+p.remainingCost!,0)):null,
      knownRemainingCost:financialAmount(next.filter(p=>!p.shared&&p.remainingCost!==null).reduce((n,p)=>n+p.remainingCost!,0))};
  }catch{return labor;}
}
