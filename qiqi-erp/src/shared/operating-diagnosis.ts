import type {AnalysisMetric,AnalysisSource,OperatingAnalysis} from './operating-analysis.js';
import type {OperatingEconomics} from './operating-economics.js';
export type DiagnosisLens='overview'|'profit'|'receivables'|'delivery';
export type DiagnosisCandidate={id:string;theme:'loss'|'contribution'|'collection'|'delivery'|'business'|'pipeline';kind:'project'|'customer';objectId:string;name:string;accountId?:string;fact:string;question:string;value?:number;unit?:string};
export type DiagnosisSource=AnalysisSource&{readId:string;origin:string;anchorId:string;original:boolean;evidenceRefs?:string[]};
export type DiagnosisQuote={sourceId:string;quote:string};
/** 支持的是原文业务条件；cause不是“文字像原因”就能确认。 */
export type DiagnosisFinding={candidateId:string;name:string;fact:string;question:string;supportTest:string;refuteTest:string;verdict:'supported'|'refuted'|'unresolved';claim:string;quotes:DiagnosisQuote[];counterQuotes:DiagnosisQuote[];limit:string;nextAction:string};
export type DiagnosisObservation={id:string;title:string;fact:string;basis:string;question:string;projectId?:string;accountId?:string};
export type DiagnosisResult={type:'operating-diagnosis-v1';receipt:string;phase:'brief'|'scanned'|'focused'|'investigating'|'reviewed'|'complete';lens:DiagnosisLens;scope:string;accountId?:string;summary?:string;observations?:DiagnosisObservation[];projectId?:string;asOfDate:string;capturedAt?:string;snapshot?:string;projectCount:number;metrics:AnalysisMetric[];candidates:DiagnosisCandidate[];currentCandidateId?:string;question?:string;sources:DiagnosisSource[];findings:DiagnosisFinding[];checks:string[];nextAction:string};
export type DiagnosisInput={action:'summarize'|'scan'|'focus'|'read'|'assess'|'finish';receipt?:string;summary?:string;observationIds?:string[];lens?:DiagnosisLens;accountId?:string;projectId?:string;objectName?:string;candidateId?:string;question?:string;supportTest?:string;refuteTest?:string;section?:'facts'|'evidence'|'note'|'activity'|'execution'|'finance'|'changes'|'timesheets';purpose?:string;check?:'support'|'refute'|'context';evidenceRefs?:string[];recordId?:string;verdict?:DiagnosisFinding['verdict'];claim?:string;quotes?:DiagnosisQuote[];counterQuotes?:DiagnosisQuote[];limit?:string;nextAction?:string};
const fields={summarize:['receipt','summary','observationIds'],scan:['lens','accountId','projectId','objectName'],focus:['receipt','candidateId','question','supportTest','refuteTest'],read:['receipt','section','purpose','check','evidenceRefs','recordId'],assess:['receipt','verdict','claim','quotes','counterQuotes','limit','nextAction'],finish:['receipt']} as const;
export function parseDiagnosisInput(raw:unknown):DiagnosisInput{
  const v=typeof raw==='string'?JSON.parse(raw):raw;if(!v||typeof v!=='object'||Array.isArray(v)||(typeof v.action!=='string'||!Object.hasOwn(fields,v.action)))throw new Error('diagnosis_input_invalid');
  const r={...v};if(Object.keys(r).some(k=>k!=='action'&&!(fields[r.action as keyof typeof fields] as readonly string[]).includes(k)))throw new Error('diagnosis_input_invalid');
  for(const k of ['receipt','accountId','projectId','candidateId','recordId'])if(r[k]!==undefined&&(typeof r[k]!=='string'||!/^[A-Za-z0-9_:-]{1,180}$/.test(r[k])))throw new Error('diagnosis_identity_invalid');
  if(r.action!=='scan'&&!r.receipt)throw new Error('diagnosis_scan_required');
  if(r.accountId&&r.projectId)throw new Error('diagnosis_scope_invalid');
  if(r.lens!==undefined&&!['overview','profit','receivables','delivery'].includes(r.lens))throw new Error('diagnosis_input_invalid');
  for(const k of ['summary','objectName','question','supportTest','refuteTest','purpose','claim','limit','nextAction'])if(r[k]!==undefined&&(typeof r[k]!=='string'||!r[k].trim()||r[k].length>600))throw new Error('diagnosis_text_invalid');
  for(const k of ['observationIds','evidenceRefs','quotes','counterQuotes'])if(typeof r[k]==='string')r[k]=JSON.parse(r[k]);
  if(r.evidenceRefs!==undefined&&(!Array.isArray(r.evidenceRefs)||r.evidenceRefs.length>8||r.evidenceRefs.some((x:unknown)=>typeof x!=='string'||!x||x.length>2048)))throw new Error('diagnosis_evidence_invalid');
  for(const k of ['quotes','counterQuotes'])if(r[k]!==undefined&&(!Array.isArray(r[k])||r[k].length>4||r[k].some((x:unknown)=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['sourceId','quote'].includes(k))||typeof (x as DiagnosisQuote).sourceId!=='string'||(x as DiagnosisQuote).sourceId.length>2200||typeof (x as DiagnosisQuote).quote!=='string'||!(x as DiagnosisQuote).quote.trim()||(x as DiagnosisQuote).quote.length>400)))throw new Error('diagnosis_quote_invalid');
  if(r.action==='summarize'&&(!r.summary||!Array.isArray(r.observationIds)||r.observationIds.length>4||new Set(r.observationIds).size!==r.observationIds.length||r.observationIds.some((id:unknown)=>typeof id!=='string'||!id||id.length>180)))throw new Error('diagnosis_observation_invalid');
  if(r.action==='focus'&&(!r.candidateId||!r.question||!r.supportTest||!r.refuteTest||r.supportTest===r.refuteTest))throw new Error('diagnosis_focus_question_required');
  if(r.action==='read'&&(!r.purpose||!['support','refute','context'].includes(r.check)||!['facts','evidence','note','activity','execution','finance','changes','timesheets'].includes(r.section)))throw new Error('diagnosis_read_purpose_required');
  if(r.action==='assess'&&(!['supported','refuted','unresolved'].includes(r.verdict)||!r.claim||!r.limit||!r.nextAction))throw new Error('diagnosis_assessment_required');
  return r as DiagnosisInput;
}
export function diagnosisCandidates(state:OperatingEconomics,base:OperatingAnalysis,receivables:OperatingAnalysis|null,lens:DiagnosisLens,pipeline:OperatingAnalysis['rows']=[]):DiagnosisCandidate[]{
  const money=(n:number,currency=state.currencyCode)=>`${new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(n/10000)}万元 · ${currency}`;
  const projects=state.items.filter(p=>(!base.accountId||p.accountId===base.accountId)&&(!base.projectId||p.id===base.projectId));
  const result:DiagnosisCandidate[]=[];
  const addProject=(p:typeof projects[number],theme:DiagnosisCandidate['theme'],fact:string,question:string)=>result.push({id:`${theme}:${p.id}`,theme,kind:'project',objectId:p.id,name:p.name,...(p.accountId?{accountId:p.accountId}:{}),fact,question,...(p.grossProfit===null?{}:{value:p.grossProfit,unit:state.currencyCode})});
  if(lens==='overview'||lens==='profit'){
    projects.filter(p=>p.grossProfit!==null&&p.grossProfit<0).sort((a,b)=>a.grossProfit!-b.grossProfit!).slice(0,3).forEach(p=>addProject(p,'loss',`报表毛利 ${money(p.grossProfit!)}；这是负毛利事实，业务原因尚未核实。`,'项目亏损的业务原因有没有可比会计明细或明确的项目原文支持？'));
    projects.filter(p=>p.grossProfit!==null&&p.grossProfit>0).sort((a,b)=>b.grossProfit!-a.grossProfit!).slice(0,1).forEach(p=>addProject(p,'contribution',`报表毛利 ${money(p.grossProfit!)}；属于已知盈利贡献，不自动代表风险。`,'主要收益贡献对应什么交付和合作事项？是否存在有原文支持的后续经营事项？'));
  }
  if(lens==='overview'||lens==='receivables')receivables?.rows.filter(r=>r.value!==undefined&&r.value>0).slice(0,3).forEach(r=>result.push({id:`collection:${r.id}`,theme:'collection',kind:'customer',objectId:r.id,accountId:r.id,name:r.name,value:r.value!,unit:receivables?.metrics.find(m=>m.key==='contract-overdueReceivables')?.unit??'原记录币种',fact:`客户收款计划逾期 ${money(r.value!,receivables?.metrics.find(m=>m.key==='contract-overdueReceivables')?.unit??'原记录币种')}；合同资金口径，未据此判断支付能力或逾期原因。`,question:'哪些具体结算、验收或支付事项有原文支持？它们是否明确对应这笔款项，是否已有完成记录？'}));
  if(lens==='overview'||lens==='delivery')projects.filter(p=>p.progressRate!==null&&p.progressRate<1&&p.plannedFinish&&p.plannedFinish<base.asOfDate).sort((a,b)=>String(a.plannedFinish).localeCompare(String(b.plannedFinish))).slice(0,3).forEach(p=>addProject(p,'delivery',`进度 ${Math.round(p.progressRate!*10000)/100}%；原计划结束 ${p.plannedFinish}。不等同违反重新确认的承诺。`,'哪些具体任务或交付事项仍未完成，有无变更后的安排或实际完成记录？'));
  if(lens==='overview'){const through=new Date(Date.parse(base.asOfDate+'T00:00:00+08:00')+7*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});pipeline.filter(r=>r.kind==='opportunity'&&r.accountId&&r.expectedCloseDate&&r.expectedCloseDate<=through).slice(0,2).forEach(r=>result.push({id:`pipeline:${r.id}`,theme:'pipeline',kind:'customer',objectId:r.accountId!,accountId:r.accountId!,name:`${r.accountName??'客户'} · ${r.name}`,fact:`商机预计成交日期 ${r.expectedCloseDate}，${r.expectedCloseDate!<base.asOfDate?'节点已过去，需核对实际进展':'节点位于未来七天，需核对推进条件'}；预计日期不是客户承诺，不计算成交概率或未来收入。`,question:'客户是否确认采购、预算、评审或成交安排？有哪些明确待办及后续进展？'}));}
  if(base.accountId&&!result.some(c=>c.kind==='customer'&&c.objectId===base.accountId))result.unshift({id:`business:${base.accountId}`,theme:'business',kind:'customer',objectId:base.accountId,accountId:base.accountId,name:base.scope,fact:'用户选择的客户范围；具体业务条件须回查原文，不因没有风险候选推断经营健康。',question:'核对用户所问的具体业务事项、原文和后续进展。'});
  if(base.projectId&&!result.length){const p=projects[0];if(p)addProject(p,'business',`用户选择的项目；进度${p.progressRate===null?'未知':`${Math.round(p.progressRate*10000)/100}%`}，具体事项待核实。`,'核对用户所问的具体项目事项及其原文。');}
  return result.slice(0,12);
}
export function validateDiagnosisQuotes(quotes:DiagnosisQuote[],sources:DiagnosisSource[]):void{
  for(const q of quotes){const source=sources.find(s=>s.id===q.sourceId);if(!source?.original||!source.text.includes(q.quote)||!q.quote.trim())throw new Error('diagnosis_quote_not_observed');}
}
