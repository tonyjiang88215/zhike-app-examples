import type {OperatingEconomics} from '../shared/operating-economics.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { readOperatingMap } from './customer-operations/erp-source.js';
import type { ErpCustomerSnapshot } from './customer-operations/erp-source.js';
import { readOperatingSummary } from './customer-operations/workbench.js';
import { readTruthBatch, readTruthEvidence } from './customer-operations/truth.js';
import { readCommercial } from './customer-operations/commercial.js';
import { getRecord } from './zhike-open-api.js';
import { readEvent } from './customer-operations/read.js';
import { analyzeEconomics, operatingObservationDate, metric, parseOperatingQuery, rounded, windowRows, type AnalysisRow, type AnalysisSource, type OperatingAnalysis } from '../shared/operating-analysis.js';

/** 同一次扫描共用读取中的来源；只在当前调用内复用，不建立跨请求缓存。 */
type OperatingAnalysisMap={directory:{items:{id:string;name:string}[]};erp:{status:'ready';items:ErpCustomerSnapshot[]}|{status:'not-configured'}|null};
type OperatingReadContext={map:Promise<OperatingAnalysisMap>;summary:Promise<Awaited<ReturnType<typeof readOperatingSummary>>|null>};
export function createOperatingReadContext(map:Promise<OperatingAnalysisMap>=readOperatingMap()):OperatingReadContext{return {map,summary:readOperatingSummary().catch(()=>null)};}
export async function analyzeOperating(input: unknown,preparedEconomics?:OperatingEconomics,reads?:OperatingReadContext): Promise<OperatingAnalysis> {
  const q=parseOperatingQuery(input),today=operatingObservationDate();
  const economics=preparedEconomics??await readOperatingEconomics();
  // 只有客户资金、商机或综合问题才读取这些独立来源，不为每次项目比较扫描正文。
  const needsCommercial=['overview','receivables','pipeline'].includes(q.view)&&!q.projectId;
  const map=needsCommercial||q.accountId?await (reads?.map??readOperatingMap()):null;
  if(q.accountId&&!map?.directory.items.some(c=>c.id===q.accountId))throw new Error('operating_analysis_scope_unavailable');
  const result=analyzeEconomics(economics,{...q,...(['receivables','pipeline'].includes(q.view)?{offset:0}:{})},today);
  if(!needsCommercial)return result;
  const customers=map!.directory.items.filter(c=>!q.accountId||c.id===q.accountId);
  const funds=map!.erp?.status==='ready'?map!.erp.items.filter(c=>customers.some(a=>a.id===c.accountId)):[];
  const fundsById=new Map(funds.map(f=>[f.accountId,f]));
  result.scope=q.accountId?customers[0]!.name:'全部可读客户与项目';
  // 客户目录作为分母；没有客户资金行也算未知，不能静默缩小到有数据的客户。
  const currencies=[...new Set(funds.map(f=>f.currencyCode??'unknown'))];
  const fundsComparable=currencies.length===1&&currencies[0]!=='unknown';
  if(fundsComparable){
    for(const [key,label] of [['contractGross','客户合同金额'],['received','客户合同已回款'],['outstanding','客户合同待回款'],['overdueReceivables','收款计划逾期']] as const)result.metrics.push(metric(`contract-${key}`,label,customers.map(c=>fundsById.get(c.id)?.[key]),currencies[0]!));
    const overdue=funds.filter(f=>f.overdueReceivables!==null&&f.overdueReceivables>0).sort((a,b)=>b.overdueReceivables!-a.overdueReceivables!);
    if(overdue.length)result.signals.push({kind:'collection',label:'客户收款计划逾期',value:rounded(overdue.reduce((n,f)=>n+f.overdueReceivables!,0)),unit:currencies[0]!,ids:overdue.map(f=>f.accountId),basis:'客户收款计划口径，独立于项目利润报表，不作为项目入账收入或会计应收余额。'});
    const outstanding=metric('outstanding','待回款',customers.map(c=>fundsById.get(c.id)?.outstanding),currencies[0]!);
    const due=metric('overdue','计划逾期',customers.map(c=>fundsById.get(c.id)?.overdueReceivables),currencies[0]!);
    if(outstanding.value!==undefined&&outstanding.value>0&&due.value!==undefined)result.signals.push({kind:'collection-share',label:'计划逾期占合同待回款',value:rounded(due.value/outstanding.value*100),unit:'%',ids:overdue.map(f=>f.accountId),basis:'仅同批客户合同资金口径；不判断客户支付能力，也不与项目报表收款相加。'});
  }
  result.notes.push('客户合同资金与项目报表各自保留读取时间及口径，不能相加或从两者差值直接推导经营变化。');
  result.sources.push({id:'customer-contract-funds',label:'客户合同与收款计划',text:`本次${customers.length}个获权客户；资金行${funds.length}项。快照日期：${[...new Set(funds.map(f=>f.snapshotDate??'未提供'))].join('、')}。各币种分别使用，不与项目报表金额相加。`});
  if(!fundsComparable)result.notes.push('客户资金来源不可用或币种未明确一致，本次不合并金额。');
  if(q.view==='receivables'){
    const rows:AnalysisRow[]=customers.map(c=>{const f=fundsById.get(c.id);return {kind:'customer',id:c.id,name:c.name,accountId:c.id,...(f?.overdueReceivables==null?{}:{value:f.overdueReceivables}),note:`合同待回款：${f?.outstanding??'未知'}；计划逾期：${f?.overdueReceivables??'未知'}；币种：${f?.currencyCode??'未提供'}；快照日期：${f?.snapshotDate??'未提供'}`};});
    if(fundsComparable)rows.sort((a,b)=>(b.value??-Infinity)-(a.value??-Infinity)||a.id.localeCompare(b.id));
    else rows.forEach(r=>{delete r.value;});
    return windowRows({...result,metrics:result.metrics.filter(m=>m.key.startsWith('contract-')),signals:result.signals.filter(s=>s.kind==='collection')},rows,q.offset??0);
  }
  const summary=await (reads?.summary??readOperatingSummary().catch(()=>null));
  if(!summary){result.notes.push('客户业务事实与商机本次未能读取，已读项目和合同资金仍有效，不把不可读当无商机。');return result;}
  const dossiers=summary.items.filter(c=>customers.some(a=>a.id===c.id));
  const opportunities=[...new Map(dossiers.flatMap(c=>c.opportunities.filter(o=>o.lifecycle==='open').map(o=>[o.id,{o,c}] as const))).values()];
  const commercialReady=dossiers.length===customers.length&&dossiers.every(c=>c.opportunityStatus==='ready');
  result.metrics.push({key:'open-opportunities',label:'在谈商机',...(commercialReady?{value:opportunities.length}:{}),knownSubtotal:opportunities.length,unit:'条',knownCount:dossiers.filter(c=>c.opportunityStatus==='ready').length,missingCount:customers.length-dossiers.filter(c=>c.opportunityStatus==='ready').length});
  result.notes.push('商机金额未提供可核验币种，不汇总为本位币或计算与项目收入的覆盖倍数；商机阶段不代表签约概率。');
  const factCustomers=[...dossiers].sort((a,b)=>{
    const loss=(id:string)=>economics.items.filter(p=>p.accountId===id&&p.grossProfit!==null&&p.grossProfit<0).reduce((n,p)=>n-p.grossProfit!,0);
    return loss(b.id)-loss(a.id)||(fundsById.get(b.id)?.overdueReceivables??0)-(fundsById.get(a.id)?.overdueReceivables??0)||a.id.localeCompare(b.id);
  });
  for(const c of factCustomers.filter(c=>c.truth.facts.length||c.truth.currentState).slice(0,6))result.sources.push({id:`customer:${c.id}`,label:`${c.name} · 业务关注线索`,text:'有客户业务资料可回查。按read-customer-evidence(facts)定位相关事项，再evidence查询原文；未确认关联的客户背景不能用于解释具体项目毛利。',objectSlug:'accounts',recordId:c.id});
  if(q.view==='pipeline'){
    const rows:AnalysisRow[]=opportunities.sort((a,b)=>String(a.o.closeDate??'9999').localeCompare(String(b.o.closeDate??'9999'))).map(({o,c})=>({kind:'opportunity',id:o.id,name:o.name,accountId:c.id,accountName:c.name,...(o.closeDate&&/^\d{4}-\d{2}-\d{2}/.test(o.closeDate)?{expectedCloseDate:o.closeDate.slice(0,10)}:{}),...(o.amount===null?{}:{value:o.amount}),note:`阶段：${o.stage??'未提供'}；预计成交：${o.closeDate??'未提供'}；原记录金额币种未提供。${o.businessContext?.nextAction??''}`}));
    return windowRows({...result,metrics:result.metrics.filter(m=>m.key==='open-opportunities'),signals:[]},rows,q.offset??0);
  }
  return result;
}

export type CustomerEvidenceQuery={accountId:string;section:'facts'|'evidence'|'note'|'activity';evidenceRefs?:string[];recordId?:string;offset?:number};
export function parseCustomerEvidence(input:unknown):CustomerEvidenceQuery{
  const r=typeof input==='string'?JSON.parse(input):input;
  if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!['accountId','section','evidenceRefs','recordId','offset'].includes(k)))throw new Error('operating_evidence_invalid');
  const v={...r};if(typeof v.evidenceRefs==='string')v.evidenceRefs=JSON.parse(v.evidenceRefs);
  if(typeof v.accountId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(v.accountId)||!['facts','evidence','note','activity'].includes(v.section))throw new Error('operating_evidence_invalid');
  if(v.offset!==undefined&&(!Number.isSafeInteger(v.offset)||v.offset<0||v.offset>5000||v.offset%12))throw new Error('operating_evidence_invalid');
  if(v.evidenceRefs!==undefined&&(!Array.isArray(v.evidenceRefs)||v.evidenceRefs.length>12||new Set(v.evidenceRefs).size!==v.evidenceRefs.length||v.evidenceRefs.some((r:unknown)=>typeof r!=='string'||!r||r.length>2048)))throw new Error('operating_evidence_invalid');
  if(v.section==='evidence'?!v.evidenceRefs?.length:!!v.evidenceRefs?.length)throw new Error('operating_evidence_invalid');
  if(['note','activity'].includes(v.section)?typeof v.recordId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(v.recordId):v.recordId!==undefined)throw new Error('operating_evidence_invalid');
  return v as CustomerEvidenceQuery;
}
export async function readCustomerEvidence(input:unknown){
  const q=parseCustomerEvidence(input),account=await getRecord('accounts',q.accountId);
  if(account.objectSlug!=='accounts'||account.recordId!==q.accountId)throw new Error('operating_evidence_scope_invalid');
  let sources:(AnalysisSource&{evidenceRefs?:string[]})[]=[],notes:string[]=[];
  if(q.section==='facts'){
    const [truths,commercial]=await Promise.all([readTruthBatch([q.accountId],20),readCommercial([q.accountId],{quotes:false})]);
    const t=truths[q.accountId]!;
    sources=[...(t.currentState?[{id:'current-state',label:'客户当前状态',text:'当前状态摘要仅用于导航，请按evidenceRefs回查原始依据。',evidenceRefs:t.currentState.evidenceRefs}]:[]),...t.facts.map((f,i)=>({id:`fact:${i}`,label:f.title,text:`业务日期：${f.occurredAt}。这是一条调查线索，须按evidenceRefs回查原文后判断，不能直接归因项目利润或客户全部回款。`,evidenceRefs:f.evidenceRefs})),...t.ongoingStates.map((s,i)=>({id:`ongoing:${i}`,label:'持续事项',text:'持续事项线索，须按evidenceRefs回查原文。',evidenceRefs:s.evidenceRefs})),...t.contactDynamics.map((s,i)=>({id:`contact:${i}`,label:s.name??'联系人动态',text:'联系人动态线索，须按evidenceRefs回查原文。',evidenceRefs:s.evidenceRefs})),...(commercial.byCustomer.get(q.accountId)??[]).map(o=>({id:`opportunity:${o.id}`,label:o.name,text:`阶段：${o.stage??'未知'}；生命周期：${o.lifecycle??'未知'}；预计成交：${o.closeDate??'未知'}。${o.description??''}\n${JSON.stringify(o.businessContext??{})}`,objectSlug:'opportunities',recordId:o.id}))];
    notes=[`业务事实状态：${t.status}；事实时间：${t.asOf??'未提供'}；商机状态：${commercial.opportunityStatus}。`,`本次最多读取20条业务事实${t.hasMoreFacts?'，仍有其他事实未包含':''}；摘要是调查线索，应使用evidenceRefs回查依据。客户级事实不能自动解释某项目毛利。`];
  }else if(q.section==='evidence'){
    const e=await readTruthEvidence(q.accountId,q.evidenceRefs!);
    sources=e.sources.map(s=>({id:`${s.objectSlug}:${s.recordId}`,label:s.title??'业务依据',text:s.excerpt??'原文节选未提供',objectSlug:s.objectSlug,recordId:s.recordId}));
    notes=[`来源为获权原文节选${e.incomplete?'，另有来源不可读或未全部返回':''}；需要详细原因可按记录身份继续note/activity读取。`];
  }else{
    const event=await readEvent(q.section,q.recordId!,q.accountId);
    sources=[{id:`${q.section}:${q.recordId}`,label:event.title,text:event.body||'原文未提供',objectSlug:q.section==='note'?'notes':'activities',recordId:q.recordId}];
  }
  const offset=q.offset??0;if(offset&&offset>=sources.length)throw new Error('operating_evidence_offset_invalid');
  return {type:'operating-evidence-v1' as const,accountId:q.accountId,accountName:account.displayLabel,section:q.section,readAt:new Date().toISOString(),asOfDate:operatingObservationDate(),sources:sources.slice(offset,offset+12).map(s=>({...s,text:`客户级资料，未核实与任何具体ERP项目的关联；不能由新采购状态推断历史项目合同、利润或逾期原因。\n${s.text}`.slice(0,3000)})),totalSources:sources.length,offset,...(offset+12<sources.length?{nextOffset:offset+12}:{}),notes};
}
