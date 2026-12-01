import type {Candidate,DeliveryCase,DocumentKind,Draft,SourceKind} from './types.js';
import {check,clone,list,object,oneOf,text} from './validation.js';
import {documentLabels} from './business-pack.js';
import {currentSources} from './record-sources.js';
import {isPresales} from './presales.js';

export const reviewTopics=['facts','commitments','completion','consistency'] as const;
export interface PreflightReview {
  checks:{topic:typeof reviewTopics[number];note:string;evidence:{sourceId:string;quote:string}[]}[];
  corrections:{kind:DocumentKind;before:string;after:string;reason:string}[];
  impacts:{kind:DocumentKind;status:'updated'|'unchanged'|'historical';note:string}[];
  decisions:{question:string;sourceId:string;quote:string}[];
}
/** 只统一等长排版字符，返回原文切片；不改数字、词语、条件或正文定位锚点。 */
function originalQuote(body:string,quote:string):string|undefined {
  if(body.includes(quote))return quote;
  const typography=(value:string)=>value.replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/\u00a0/g,' ');
  const normalized=typography(body),needle=typography(quote),start=normalized.indexOf(needle);
  return start>=0&&normalized.indexOf(needle,start+1)<0?body.slice(start,start+quote.length):undefined;
}
export function reviewEvidence(s:DeliveryCase,raw:unknown,customerOnly=false,label='核对',allowedKinds?:readonly SourceKind[]) {
  const row=object(raw,['sourceId','quote']),quote=text(row.quote,'核对引文',2000);
  const allowed=currentSources(s.sources).filter(a=>allowedKinds?allowedKinds.includes(a.kind):!customerOnly||['customer','simulated'].includes(a.kind));
  const matches=allowed.flatMap(source=>{const original=originalQuote(source.text,quote);return original?[{source,quote:original}]:[];});
  const matched=matches.find(a=>a.source.id===row.sourceId)??(matches.length===1?matches[0]:undefined),source=matched?.source;
  if(!source){const selected=allowed.find(a=>a.id===row.sourceId);check(!selected,`${label}引文无法唯一对应《${selected?.title}》的连续原文。引号与不换行空格差异已兼容，请检查具体文字，不要反复更换来源类型。原文片段：${selected?.text.slice(0,350)}`);}
  check(source,allowedKinds?`${label}引文不在本项允许的当前来源中（${allowedKinds.join('、')}）。请使用真实来源原句，不用模板证实事实或新增客户义务。`:`${label}引文无法定位当前${customerOnly?'客户':'原始'}资料。不能引用工作稿或产品介绍来新增客户义务；请复制 sources 中的准确 sourceId 和连续原文，不要只修改 decisions。`);
  return {sourceId:source.id,quote:matched!.quote};
}
export function reviewChecks(s:DeliveryCase,value:unknown):PreflightReview['checks'] {
  // 售前能力核对需要产品依据，结构核对需要标准；二者不能被迫改引客户纪要。
  const presalesKinds:Record<typeof reviewTopics[number],readonly SourceKind[]>={facts:['customer','simulated','official'],commitments:['customer','simulated','official'],completion:['customer','simulated'],consistency:['customer','simulated','official','method']};
  const checks=list(value,4).map(raw=>{const row=object(raw,['topic','note','evidence']),topic=oneOf(row.topic,reviewTopics),items=list(row.evidence,8).map(e=>reviewEvidence(s,e,topic!=='facts',`${topic}核对`,isPresales(s)?presalesKinds[topic]:undefined));check(items.length,'每类核对需要当前资料依据。');return {topic,note:text(row.note,'核对说明',500),evidence:items};});
  check(reviewTopics.every(topic=>checks.filter(c=>c.topic===topic).length===1),'事实、承诺、完成与跨文书四类复核均须完成。');return checks;
}
export function reviewDecisions(s:DeliveryCase,value:unknown):PreflightReview['decisions'] {
  const decisions=list(value,4).map(raw=>{const row=object(raw,['question','sourceId','quote']);return {question:text(row.question,'需要判断的事项',500),...reviewEvidence(s,{sourceId:row.sourceId,quote:row.quote},true,'待决事项')};});
  check(new Set(decisions.map(d=>d.question)).size===decisions.length,'请合并重复待决事项。');return decisions;
}
/** 保留正文与实际复核的来源依赖；这不是逐句支持性认证，不给旧绑定稿追加核验标记。 */
export function associateReviewSources(s:DeliveryCase,doc:Draft,review:Pick<PreflightReview,'checks'|'decisions'>):Draft {
  if(!isPresales(s)||doc.sourceBindings!==undefined)return doc;
  const business=new Set(currentSources(s.sources).filter(source=>source.kind!=='method').map(source=>source.id));
  const used=[...review.checks.flatMap(item=>item.evidence),...review.decisions].map(item=>item.sourceId).filter(key=>business.has(key));
  const sourceIds=[...new Set([...doc.sourceIds,...used])];check(sourceIds.length<=20,'方案关联的正文和复核来源最多20份，请缩小本轮资料范围。');
  return {...doc,sourceIds};
}
export function relatedMaterials(s:Pick<DeliveryCase,'artifacts'>) {
  return (Object.keys(documentLabels) as DocumentKind[]).flatMap(kind=>{const d=s.artifacts.filter(a=>a.kind===kind).at(-1);return d?[clone(d)]:[];});
}
/** 复核未改变文书或依据时，不让顾问再次保存相同材料。 */
export function candidateNeedsSave(s:DeliveryCase,candidate:Candidate):boolean {
  if(Object.values(candidate.changes??{}).some(rows=>rows.length))return true;
  return candidate.documents.some(doc=>{
    const old=s.artifacts.filter(a=>a.kind===doc.kind).at(-1);
    return !old||old.title!==doc.title||old.content!==doc.content||old.requirementsKey!==JSON.stringify(s.requirements)
      ||(candidate.purpose==='acceptance'&&old.resultKey!==JSON.stringify(s.results))
      ||JSON.stringify([...old.sourceIds].sort())!==JSON.stringify([...doc.sourceIds].sort())||JSON.stringify(old.sourceBindings)!==JSON.stringify(doc.sourceBindings);
  });
}
/** 引文存在仅证明出处有效；含义、承诺与推理是否成立仍须由模型复核，不是事实认证。 */
export function finishPreflight(s:DeliveryCase,draft:Candidate,value:unknown):{candidate:Candidate;review:PreflightReview} {
  check(s.opportunityId===draft.opportunityId,'复核不属于当前业务。');check(s.version===draft.basis,'业务已变化，请重新起草并复核。');
  const v=object(value,['corrections','checks','impacts','decisions']),candidate=clone(draft),kinds=Object.keys(documentLabels) as DocumentKind[];
  const checks=reviewChecks(s,v.checks);
  const corrections=list(v.corrections,24).map(raw=>{
    const row=object(raw,['kind','before','after','reason']),kind=oneOf(row.kind,kinds),doc=candidate.documents.find(d=>d.kind===kind);
    check(doc,'只能修正这轮准备的材料，不能修改冻结包或其他阶段。');
    check(typeof row.before==='string'&&row.before.trim().length>0&&row.before.length<=8192,'请提供需要修正的准确原文。');
    check(typeof row.after==='string'&&row.after.length<=8192,'修订内容超限。');
    const before=row.before,after=row.after,index=doc.content.indexOf(before);
    check(index>=0&&doc.content.indexOf(before,index+before.length)<0,'修订原文无法唯一定位，请包含相邻上下文后重试。');
    check(before!==after,'无需提交未改变的片段。');doc.content=doc.content.slice(0,index)+after+doc.content.slice(index+before.length);
    return {kind,before,after,reason:text(row.reason,'修正原因',500)};
  });
  const decisions=reviewDecisions(s,v.decisions);candidate.questions=decisions.map(d=>d.question);
  const related=relatedMaterials(s),impacts=list(v.impacts,8).map(raw=>{
    const row=object(raw,['kind','note']),kind=oneOf(row.kind,kinds),old=related.find(d=>d.kind===kind),next=candidate.documents.find(d=>d.kind===kind);
    check(old,'关联核对仅引用当前最新材料。');const expected:'updated'|'unchanged'|'historical'=next?(next.content===old.content&&next.title===old.title?'unchanged':'updated'):'historical';
    return {kind,status:expected,note:text(row.note,'关联影响',500)};
  });
  check(related.every(d=>impacts.filter(i=>i.kind===d.kind).length===1),'请核对每类已存材料的关联影响，不能遗漏配套稿。');
  const review={checks,corrections,impacts,decisions};candidate.documents=candidate.documents.map(doc=>associateReviewSources(s,doc,review));
  return {candidate,review};
}
