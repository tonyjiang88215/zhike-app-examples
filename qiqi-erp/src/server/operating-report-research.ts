import {queryBusinessTruth,queryBusinessTruthEvidence,OpenApiDataError} from './zhike-open-api.js';
import {readCommercialOpportunity} from './customer-operations/commercial.js';
import {reportInput,reportSectionKeys,type ReportPacket,type ReportResearch,type ReportResearchItem,type ReportSectionKey} from '../shared/operating-report.js';
import {rounded,type AnalysisRow} from '../shared/operating-analysis.js';

/** offset为筛选、排序后行偏移；不改变计算分母，汇总始终覆盖完整筛选集。 */
export type DataDrill={section:ReportSectionKey;accountId?:string;objectId?:string;cohort:'all'|'positive'|'loss'|'past-plan'|'unknown';offset:number};
export type BusinessDrill={section:'facts'|'evidence'|'opportunity';objectSlug:'accounts'|'opportunities';recordId:string;purpose:string;check:'context'|'support'|'refute';evidenceRefs?:string[]};
export type ResearchRead={query:DataDrill|BusinessDrill;result:ReportResearch};
const object=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('report_business_response_invalid');return v as Record<string,unknown>;};
const text=(v:unknown,max=4096)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw new Error('report_business_text_invalid');return v;};
const list=(v:unknown,max=50):unknown[]=>{if(!Array.isArray(v)||v.length>max)throw new Error('report_business_list_invalid');return v;};
const refs=(v:unknown)=>list(v).map(v=>text(v,2048));
const optional=(v:unknown)=>v===null||v===undefined?undefined:text(v);
function inScope(packet:ReportPacket,accountId:string){return packet.accountId===accountId||Object.values(packet.tables).some(t=>t.rows.some(r=>r.accountId===accountId||r.kind==='customer'&&r.id===accountId));}
function subject(packet:ReportPacket,slug:BusinessDrill['objectSlug'],id:string){
 if(slug==='accounts'){if(!inScope(packet,id))throw new Error('report_business_scope_invalid');return id;}
 const row=packet.tables.pipeline.rows.find(r=>r.kind==='opportunity'&&r.id===id);if(!row?.accountId||!inScope(packet,row.accountId))throw new Error('report_business_scope_invalid');return row.accountId;
}
export function parseDataDrill(raw:unknown):DataDrill{
 const r=reportInput(raw,['section','accountId','objectId','cohort','offset']);
 if(!reportSectionKeys.includes(r.section as ReportSectionKey)||!['all','positive','loss','past-plan','unknown'].includes(String(r.cohort??'all')))throw new Error('report_drill_invalid');
 const cohort=(r.cohort??'all') as DataDrill['cohort'];if(['positive','loss'].includes(cohort)&&r.section!=='profit'||cohort==='past-plan'&&r.section!=='delivery')throw new Error('report_drill_cohort_invalid');
 const offset=r.offset??0;if(!Number.isInteger(offset)||Number(offset)<0||Number(offset)>1200)throw new Error('report_drill_offset_invalid');
 return {section:r.section as ReportSectionKey,cohort,offset:Number(offset),...(r.accountId===undefined?{}:{accountId:text(r.accountId,200)}),...(r.objectId===undefined?{}:{objectId:text(r.objectId,200)})};
}
export function drillReportData(packet:ReportPacket,q:DataDrill,id:string){
 const table=packet.tables[q.section];if(q.accountId&&!inScope(packet,q.accountId))throw new Error('report_business_scope_invalid');
 if(q.objectId&&!table.rows.some(r=>r.id===q.objectId&&(!q.accountId||r.accountId===q.accountId||r.kind==='customer'&&r.id===q.accountId)))throw new Error('report_business_scope_invalid');
 const value=(r:AnalysisRow)=>q.section==='profit'?r.grossProfit:q.section==='receivables'?r.value:q.section==='delivery'?r.progressRate:undefined;
 const rows=table.rows.filter(r=>(!q.accountId||r.accountId===q.accountId||r.kind==='customer'&&r.id===q.accountId)&&(!q.objectId||r.id===q.objectId)).filter(r=>q.cohort==='all'||q.cohort==='unknown'&&value(r)===undefined||q.cohort==='positive'&&r.grossProfit!==undefined&&r.grossProfit>0||q.cohort==='loss'&&r.grossProfit!==undefined&&r.grossProfit<0||q.cohort==='past-plan'&&r.progressRate!==undefined&&r.progressRate<1&&!!r.plannedFinish&&r.plannedFinish<packet.asOfDate).sort((a,b)=>Math.abs(value(b)??0)-Math.abs(value(a)??0)||a.id.localeCompare(b.id));
 const known=rows.filter(r=>value(r)!==undefined),monetary=['profit','receivables'].includes(q.section),knownSubtotal=monetary&&known.length?rounded(known.reduce((n,r)=>n+value(r)!,0)):undefined;
 const fullAbs=monetary?table.rows.reduce((n,r)=>n+Math.abs(value(r)??0),0):0,selectedAbs=monetary?known.reduce((n,r)=>n+Math.abs(value(r)!),0):0;
 const summary={totalRows:rows.length,...(q.section==='pipeline'?{}:{knownCount:known.length,missingCount:rows.length-known.length}),...(knownSubtotal===undefined?{}:{knownSubtotal,unit:table.unit}),...(fullAbs?{absoluteContributionShare:rounded(selectedAbs/fullAbs*100)}:{})};
 if(q.offset>rows.length)throw new Error('report_drill_offset_invalid');
 const page=rows.slice(q.offset,q.offset+20),notes=[...table.notes,'汇总覆盖筛选后全部行，当前页最多20行；绝对贡献占比的分母为本报告同表所有已知金额绝对值之和，并非收入份额。','客户合同资金、项目利润与商机是不同口径；同客户关联不代表同合同或项目因果。',...(q.section==='pipeline'?['商机金额币种未知，不汇总金额；请继续读取商机业务事实与实际推进条件。']:[])];
 const result:ReportResearch={id,kind:'data',title:`${table.title} · ${q.accountId?'客户下钻':q.objectId?'对象下钻':q.cohort==='all'?'全量比较':q.cohort}`,notes,items:[{kind:'calculation',title:'筛选口径与完整计算',text:JSON.stringify({query:q,...summary})},...page.map(r=>({kind:r.kind,title:r.name,text:JSON.stringify(r)}))]};
 return {result,rows:page,summary,...(q.offset+page.length<rows.length?{nextOffset:q.offset+page.length}:{}),available:table.available};
}
export function parseBusinessDrill(raw:unknown):BusinessDrill{
 const r=reportInput(raw,['section','objectSlug','recordId','purpose','check','evidenceRefs']);
 if(!['facts','evidence','opportunity'].includes(String(r.section))||!['accounts','opportunities'].includes(String(r.objectSlug))||!['context','support','refute'].includes(String(r.check)))throw new Error('report_business_input_invalid');
 const evidenceRefs=r.evidenceRefs===undefined?undefined:refs(typeof r.evidenceRefs==='string'?JSON.parse(r.evidenceRefs):r.evidenceRefs);
 if(r.section==='evidence'?(!evidenceRefs?.length||evidenceRefs.length>5||new Set(evidenceRefs).size!==evidenceRefs.length):evidenceRefs!==undefined)throw new Error('report_business_refs_invalid');
 if(r.section==='opportunity'&&r.objectSlug!=='opportunities')throw new Error('report_business_input_invalid');
 return {section:r.section as BusinessDrill['section'],objectSlug:r.objectSlug as BusinessDrill['objectSlug'],recordId:text(r.recordId,200),purpose:text(r.purpose,600),check:r.check as BusinessDrill['check'],...(evidenceRefs?{evidenceRefs}:{})};
}
async function readBusinessData(packet:ReportPacket,q:BusinessDrill,id:string,previous:ResearchRead[]):Promise<ReportResearch>{
 const accountId=subject(packet,q.objectSlug,q.recordId),record={objectSlug:q.objectSlug,recordId:q.recordId};
 const common={id,kind:q.section,subjectObject:q.objectSlug,subjectId:q.recordId,accountId,notes:[`调查目的：${q.purpose}；读取用途：${q.check}。`,'业务事实为当前派生快照，须回查依据；客户级背景不能直接解释项目利润或全部回款。']} satisfies Partial<ReportResearch>;
 if(q.section==='opportunity'){
  const r=await readCommercialOpportunity(accountId,q.recordId);
  return {...common,title:`商机记录 · ${r.name}`,items:[{kind:'opportunity-record',title:r.name,text:JSON.stringify(r).slice(0,8000)}],notes:[...common.notes,'原始商机字段不等于客户确认；阶段非概率，预计日期不是承诺，金额币种未知不汇总。',...(JSON.stringify(r).length>8000?['商机原字段超过8000字符，本次返回截取内容，未读取的部分不能作为完整分析依据。']:[])]};
 }
 if(q.section==='evidence'){
  const allowed=new Set(previous.filter(r=>r.result.kind==='facts'&&r.result.subjectObject===q.objectSlug&&r.result.subjectId===q.recordId).flatMap(r=>r.result.items.flatMap(i=>i.evidenceRefs??[])));
  if(q.evidenceRefs!.some(ref=>!allowed.has(ref)))throw new Error('report_business_ref_outside_subject');
  const response=object(await queryBusinessTruthEvidence({items:q.evidenceRefs!.map(evidenceRef=>({record,evidenceRef}))})),wanted=new Set(q.evidenceRefs),items:ReportResearchItem[]=[],notes=[...common.notes];
  for(const raw of list(response.items)){const r=object(raw),identity=object(r.record);if(identity.objectSlug!==q.objectSlug||identity.recordId!==q.recordId||!wanted.delete(text(r.evidenceRef,2048)))throw new Error('report_business_response_scope_invalid');
   if(r.error!==undefined)throw new Error('report_business_evidence_unavailable');const d=object(r.data);
   if(typeof d.hasUnavailableSources!=='boolean'||typeof d.hasMoreSources!=='boolean')throw new Error('report_business_response_invalid');
   if(d.hasUnavailableSources||d.hasMoreSources)notes.push('本次依据存在不可用或未返回来源，不视为完整原文历史。');
   for(const raw of list(d.sources,20)){const s=object(raw);if(!['notes','activities','tasks'].includes(String(s.objectSlug)))throw new Error('report_business_response_invalid');items.push({kind:`original:${s.objectSlug}`,objectSlug:String(s.objectSlug),recordId:text(s.recordId,200),title:optional(s.title)??text(s.recordId),text:optional(s.excerpt)??'该来源未公开正文，不可引用为原文。',...(s.occurredAt===null?{}:{date:text(s.occurredAt)}),evidenceRefs:[text(r.evidenceRef,2048)]});}
  }
  if(wanted.size)throw new Error('report_business_response_incomplete');
  return {...common,title:`${q.objectSlug==='accounts'?'客户':'商机'}原始依据`,items,notes:[...new Set(notes),'公开接口返回来源摘录，不代表全文；按发生时间核对后续完成与相反记录，不能用读取时间替代发生时间。']};
 }
 const response=object(await queryBusinessTruth({records:[record],factLimit:20})),entries=list(response.items,1);if(entries.length!==1)throw new Error('report_business_response_incomplete');
 const r=object(entries[0]),identity=object(r.record);if(identity.objectSlug!==q.objectSlug||identity.recordId!==q.recordId)throw new Error('report_business_response_scope_invalid');if(r.error!==undefined)throw new Error('report_business_facts_unavailable');
 const d=object(r.data),availability=object(d.availability);if(!['ready','partial','unavailable'].includes(String(availability.status)))throw new Error('report_business_response_invalid');
 const notes=[...common.notes,`事实快照可用性：${availability.status}；${refs(availability.reasons).join('、')}`],items:ReportResearchItem[]=[];
 for(const flag of ['hasMoreBusinessFacts','hasMoreOngoingStates','hasMoreContactDynamics']){if(typeof d[flag]!=='boolean')throw new Error('report_business_response_invalid');if(d[flag])notes.push(`${flag}：当前投影未覆盖全部；公开接口无历史翻页，不得声明穷尽。`);}
 if(availability.status!=='unavailable'){
  for(const raw of list(d.businessFacts,20)){const f=object(raw);items.push({kind:'business-fact',title:text(f.title),text:optional(f.evidenceSummary)??'未公开事实详情，需回查依据。',date:text(f.occurredAt),evidenceRefs:refs(f.evidenceRefs)});}
  if(d.currentState!==null){const s=object(d.currentState);items.push({kind:'current-state',title:'当前业务状态',text:text(s.text),date:text(s.effectiveAt),evidenceRefs:refs(s.evidenceRefs)});}
  for(const raw of list(d.ongoingStates,20)){const s=object(raw);if(!Number.isInteger(s.ageDays)||!Number.isInteger(s.durationDays)||Number(s.ageDays)<0||Number(s.durationDays)<0)throw new Error('report_business_response_invalid');items.push({kind:'ongoing-state',title:text(s.type),text:`${text(s.text)}；持续${s.durationDays}天，锚点距今${s.ageDays}天；起始${text(s.activeSince)}，计算于${text(s.calculatedAt)}`,date:text(s.anchorAt),evidenceRefs:refs(s.evidenceRefs)});}
  for(const raw of list(d.contactDynamics,20)){const c=object(raw);items.push({kind:'contact-dynamic',title:[optional(c.name),optional(c.title)].filter(Boolean).join(' · ')||'联系人动态',text:text(c.factText),date:text(c.occurredAt),evidenceRefs:refs(c.evidenceRefs)});}
 }
 return {...common,availability:availability.status as 'ready'|'partial'|'unavailable',title:`${q.objectSlug==='accounts'?'客户':'商机'}业务事实 · ${optional(identity.displayLabel)??q.recordId}`,observedAt:text(d.asOf),items,notes:[...notes,'每个对象最多最近20条事实、20条持续状态与20条联系人动态；无历史分页。先查关键依据，再读取相关商机并比较较晚记录。']};
}

export async function readReportBusiness(packet:ReportPacket,q:BusinessDrill,id:string,previous:ResearchRead[]):Promise<ReportResearch>{
 try{return await readBusinessData(packet,q,id,previous);}
 catch(error){
  if(!(error instanceof OpenApiDataError)||error.status!==403||error.code!=='execution_mode_not_supported')throw error;
  return {availability:'unavailable',failureCode:'execution_mode_not_supported',id,kind:q.section,subjectObject:q.objectSlug,subjectId:q.recordId,accountId:subject(packet,q.objectSlug,q.recordId),title:`${q.objectSlug==='accounts'?'客户':'商机'}业务事实 · 本次不可读`,items:[],notes:['正式业务事实接口尚不支持当前用户执行模式（403 execution_mode_not_supported）。本次未读取业务事实或依据，不代表没有事实。','未切换为权限更大的安装凭据；报告必须标明这一覆盖限制，不能用摘要、假设或录入字段替代事实。',`调查目的：${q.purpose}；读取用途：${q.check}。`]};
 }
}
