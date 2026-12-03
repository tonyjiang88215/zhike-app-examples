import type { FinancialDetail } from '../server/customer-financial-data.js';
import type { CustomerBusinessView } from '../server/business-data.js';

type Funds = Pick<CustomerBusinessView, 'contractAmount' | 'invoicedAmount' | 'receivedAmount'
  | 'outstandingAmount' | 'overdueAmount'>;

/** 共同原币尺度涵盖退款与超额开票，显示比例不被图形边界截断。 */
export function fundsComparison(value: Funds) {
  const amounts = [value.contractAmount, value.invoicedAmount, value.receivedAmount, value.outstandingAmount];
  if (![...amounts, value.overdueAmount].every(Number.isFinite)) throw new Error('business_amount_invalid');
  const minimum = Math.min(0, ...amounts);
  const maximum = Math.max(0, ...amounts);
  const span = maximum - minimum || 1;
  const position = (amount: number) => (amount - minimum) / span * 100;
  const zero = position(0);
  const rows = [
    { key: 'invoice', label: '已开票', amount: value.invoicedAmount },
    { key: 'received', label: '已实收', amount: value.receivedAmount },
    { key: 'outstanding', label: '合同未收', amount: value.outstandingAmount },
  ].map(row => ({ ...row, start: Math.min(zero, position(row.amount)),
    width: Math.abs(row.amount) / span * 100,
    share: value.contractAmount > 0 ? row.amount / value.contractAmount * 100 : null,
    overdueWidth: row.key === 'outstanding' && value.overdueAmount >= 0
      && value.overdueAmount <= value.outstandingAmount ? value.overdueAmount / span * 100 : 0,
  }));
  return { minimum, maximum, zero, contractPosition: position(value.contractAmount), rows };
}

export const businessMoney = (amount: number, currency: string) => new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(amount);

export const businessPercent = (share: number | null) => share === null ? '比例未可比较'
  : `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(share)}%`;


/** 逐合同核对标的完整度和原币，再按各合同实际回款比例折算无税收入柱；混合税率不统一倒算。 */
export function contractForecast(amounts:FinancialDetail['contractAmounts'],contracts:CustomerBusinessView['contracts'],currency:string,projectId?:string) {
  const unknown={netAmount:null,paymentRatio:null};
  if(!amounts||!contracts.length)return unknown;
  let net=0,paidNet=0,paymentsKnown=true;
  for(const contract of contracts){
    const rows=amounts.filter(r=>r.contractId===contract.id);
    if(!rows.length||rows.some(r=>r.currencyCode!==currency||(projectId&&r.projectId!==projectId)
      ||!Number.isFinite(r.netAmount)||!Number.isFinite(r.grossAmount))
      ||Math.abs(rows.reduce((n,r)=>n+r.grossAmount,0)-contract.contractAmount)>.02)return unknown;
    const contractNet=rows.reduce((n,r)=>n+r.netAmount,0);
    net+=contractNet;
    const paid=contract.receivedAmount,unpaid=contract.outstandingAmount,gross=contract.contractAmount;
    if(gross<=0||paid<0||unpaid<0||Math.abs(paid+unpaid-gross)>.02)paymentsKnown=false;
    else paidNet+=contractNet*paid/gross;
  }
  const netAmount=Math.round(net*100)/100;
  return {netAmount,paymentRatio:paymentsKnown&&netAmount>0&&paidNet>=0&&paidNet<=netAmount?paidNet/netAmount:null};
}

const costSources=['reimburse','payable','corporate','allocation','allocationOut','labor'];
/** 四页唯一范围投影：按可信ID过滤，不改写原数据；已核定部分与完整合计分开。 */
export function customerOperatingScope(detail:FinancialDetail,business:CustomerBusinessView,projectId:string|null) {
  const projects=projectId?detail.projects.filter(p=>p.id===projectId):detail.projects;
  const ids=new Set(projects.map(p=>p.id)),c=business.currencyCode;
  const contracts=projectId?business.contracts.filter(r=>r.projectId===projectId):business.contracts;
  const contractIds=new Set(contracts.map(r=>r.id));
  const sum=(key:'contractAmount'|'receivedAmount'|'outstandingAmount'|'invoicedAmount'|'overdueAmount')=>Math.round(contracts.reduce((n,r)=>n+r[key],0)*100)/100;
  const scopedBusiness=projectId?{...business,contracts,contractCount:contracts.length,contractAmount:sum('contractAmount'),receivedAmount:sum('receivedAmount'),outstandingAmount:sum('outstandingAmount'),invoicedAmount:sum('invoicedAmount'),overdueAmount:sum('overdueAmount')}:business;
  const amounts=detail.currencies.find(r=>r.currencyCode===c);
  const incomeRead=detail.sources[projectId?'projectIncome':'income']?.status==='ready';
  const confirmed=incomeRead?(projectId?projects.reduce((n,p)=>n+(p.currencies.find(r=>r.currencyCode===c)?.income??0),0):amounts?.income??0):null;
  const forecast=contractForecast(detail.contractAmounts,contracts,c,projectId??undefined).netAmount;
  const futureIncome=forecast!==null&&confirmed!==null&&forecast>=confirmed?Math.round((forecast-confirmed)*100)/100:null;
  const included=projectId?projects:projects.filter(p=>!p.shared&&!p.ownershipUnknown);
  const includedIds=new Set(included.map(p=>p.id));
  const investment=costSources.every(k=>detail.sources[k]?.status==='ready')?Math.round(included.reduce((n,p)=>n+(p.currencies.find(r=>r.currencyCode===c)?.investment??0),0)*100)/100:null;
  const labor=detail.forward?.labor?.projects.filter(p=>includedIds.has(p.projectId))??[];
  const priced=labor.filter(p=>p.remainingCost!==null&&p.remainingHours!==null);
  const hoursKnown=labor.filter(p=>p.remainingHours!==null);
  const missing=projects.filter(p=>!priced.some(r=>r.projectId===p.id));
  const remaining=priced.length?Math.round(priced.reduce((n,p)=>n+p.remainingCost!,0)*100)/100:null;
  const remainingHours=hoursKnown.length?hoursKnown.reduce((n,p)=>n+p.remainingHours!,0):null;
  const shared=projects.some(p=>p.shared||p.ownershipUnknown);
  const balance=forecast!==null&&futureIncome!==null&&investment!==null&&remaining!==null&&!shared&&(!projectId?detail.unassignedIncomeCount===0:true)?Math.round((forecast-investment-remaining)*100)/100:null;
  const actual=detail.forward?.actualLabor?.filter(r=>includedIds.has(r.projectId)&&r.currencyCode===c)??[];
  const actualHours=detail.sources.labor?.status==='ready'?included.reduce((n,p)=>n+(p.currencies.find(r=>r.currencyCode===c)?.hours??0),0):null;
  const actualCost=detail.sources.labor?.status==='ready'?included.reduce((n,p)=>n+(p.currencies.find(r=>r.currencyCode===c)?.labor??0),0):null;
  const tasks=detail.forward?.executionTasks?.filter(r=>ids.has(r.projectId))??[];
  const completed=tasks.filter(r=>r.done).length;
  const events=detail.forward?.events.filter(e=>projectId?(e.kind==='receipt'?Boolean(e.contractId&&contractIds.has(e.contractId)):e.projectId===projectId):true)??[];
  const receipts=detail.receiptItems?.filter(r=>r.currencyCode===c&&(projectId?(r.contractId?contractIds.has(r.contractId):r.projectId===projectId):true))??[];
  const people=new Map<string,{id:string;label:string;actualHours:number;actualCost:number;remainingHours:number|null;remainingCost:number|null}>();
  for(const r of actual){const key=r.personId??'unassigned',p=people.get(key)??{id:key,label:r.personLabel,actualHours:0,actualCost:0,remainingHours:0,remainingCost:0};p.actualHours+=r.hours;p.actualCost+=r.cost;people.set(key,p);}
  for(const p of labor)for(const r of p.rows??[]){const key=r.personId??'unassigned',person=people.get(key)??{id:key,label:r.personLabel,actualHours:0,actualCost:0,remainingHours:0,remainingCost:0};person.remainingHours=person.remainingHours===null||r.remainingHours===null?null:person.remainingHours+r.remainingHours;person.remainingCost=person.remainingCost===null||r.remainingCost===null?null:person.remainingCost+r.remainingCost;people.set(key,person);}
  // 历史投入人员所在项目未编制完整资源时，不能据“没有未来资源行”推断剩余为零。
  const missingIds=new Set(missing.map(p=>p.id));
  for(const r of actual)if(missingIds.has(r.projectId)){const p=people.get(r.personId??'unassigned');if(p){p.remainingHours=null;p.remainingCost=null;}}
  const totalHours=actualHours!==null&&remainingHours!==null?actualHours+remainingHours:null;
  return {projectId,projects,business:scopedBusiness,confirmed,forecast,futureIncome,investment,remaining,remainingHours,actualHours,actualCost,balance,missing,shared,labor,actual,tasks,completed,events,receipts,people:[...people.values()],totalHours,
    taskRate:tasks.length?completed/tasks.length*100:null,hourRate:totalHours!==null&&totalHours>0&&actualHours!==null?actualHours/totalHours*100:null,
    detail,plans:detail.forward?.receiptPlans?.filter(p=>contractIds.has(p.contractId))??[],
    planDetailsReady:detail.forward?.sources.plans?.status==='ready'&&detail.forward.receiptPlans!==undefined,
    tasksReady:detail.forward?.sources.tasks?.status==='ready'&&detail.forward?.sources.workTasks?.status==='ready'&&detail.forward.executionTasks!==undefined,
    actualReady:detail.forward?.sources.laborActual?.status==='ready'&&detail.forward.actualLabor!==undefined,
    plansReady:detail.forward?.sources.plans?.status==='ready',receiptsReady:detail.sources.receipt?.status==='ready',
    label:projectId?projects[0]?.label??'项目不可见':'客户整体',asOfDate:detail.forward?.asOfDate??business.asOfDate};
}
export type CustomerOperatingScope=ReturnType<typeof customerOperatingScope>;

/** 未收计划按原日期聚合；今天只是观察节点，缺失来源不生成零额计划。 */
export function receiptTimeline(scope:CustomerOperatingScope) {
  if(!scope.plansReady)return null;
  const dates=new Map<string,number>();
  let dated=0;
  for(const e of scope.events){
    if(e.kind!=='receipt'||e.amount===null||!e.plannedFinish)continue;
    const cents=Math.round(e.amount*100);dated+=cents;
    dates.set(e.plannedFinish,(dates.get(e.plannedFinish)??0)+cents);
  }
  const nodes=[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([date,cents])=>({date,amount:cents/100,status:date<scope.asOfDate?'overdue':date===scope.asOfDate?'due':'future'}));
  return {nodes,futureAmount:nodes.filter(n=>n.status!=='overdue').reduce((n,r)=>n+Math.round(r.amount*100),0)/100,
    undated:Math.max(0,Math.round(scope.business.outstandingAmount*100)-dated)/100};
}
