import { businessPack, survey, documentLabels, resultLabels } from './business-pack.js';
import { check, object, text, id, integer, list, oneOf, date, clone } from './validation.js';
import type { Actor, Artifact, Candidate, CandidateChanges, Command, DeliveryCase, DocumentKind, Draft, Purpose, Quote, QuoteLine, Source } from './types.js';
import scenario from './scenario.json';
import {isPresales} from './presales.js';
import {currentSources,parseRecordSource} from './record-sources.js';
import {parseSourceBindings,retainSourceBindings} from './source-bindings.js';
import {parseInputReference} from './input-evidence.js';
import {parseMaterialReference,materialKind} from './prepared-materials.js';
export { UserError } from './validation.js';

const documentKinds = Object.keys(documentLabels) as DocumentKind[];
const purposes = ['customer','implementation','acceptance'] as const;
const requirementsKey = (s: DeliveryCase) => JSON.stringify(s.requirements);
function source(s: DeliveryCase, sourceId: unknown, evidence = false): Source {
  const found = s.sources.find(v => v.id === id(sourceId));
  check(found, '资料来源不存在于当前业务。');
  check(!evidence || ['customer','simulated'].includes(found.kind), '需要客户确认或实际结果来源，不能使用官方能力介绍。'); return found;
}
function sourceIds(s: DeliveryCase, value: unknown): string[] {
  const ids = list(value, 20).map(v => source(s,v).id); check(ids.length && new Set(ids).size === ids.length, '每份材料需要准确且不重复的来源。'); return ids;
}
function parseSource(value: unknown): Source {
  const v = object(value, ['id','kind','title','text','url','recordSource','inputReference','materialReference']);
  text(v.text,'资料正文',12000);
  const result: Source = { id: id(v.id), kind: oneOf(v.kind, ['customer','simulated','official','method','internal']), title: text(v.title, '资料名称', 160), text:v.text as string };
  if(v.materialReference!==undefined){check(!v.recordSource&&!v.inputReference&&!v.url,'整理资料不能混用来源身份。');result.materialReference=parseMaterialReference(v.materialReference);check(result.kind===materialKind(result.materialReference.role),'整理资料用途不匹配。');}
  if(v.recordSource!==undefined){check(result.kind==='customer','CRM原文不能标成其他资料。');result.recordSource=parseRecordSource(v.recordSource);}
  if(v.inputReference!==undefined){check(!v.recordSource&&!v.url&&result.kind!=='simulated','文档来源不能混用其他来源身份。');result.inputReference=parseInputReference(v.inputReference);}
  if (v.url !== undefined) {
    const url = new URL(text(v.url, '原件链接', 1000)); check(url.protocol === 'https:' && !url.username && !url.password, '原件链接需要 HTTPS 地址。'); result.url = url.href;
  }
  return result;
}
function sales(s: DeliveryCase, a: Actor): void { check(a.memberId === s.salesOwnerId, '此操作需要销售负责人处理。'); }
function delivery(s: DeliveryCase, a: Actor, received = true): void {
  check(s.commitment && a.memberId === s.commitment.deliveryOwnerId, '此操作需要实施负责人处理。');
  check(!received || s.receivedAt, '请先接收准确交接包。');
}
function confirmed(s: DeliveryCase): boolean { return s.requirements.some(r => r.included) && s.requirements.every(r => r.confirmed); }
export function createCase(opportunityId: string, name: string, memberId: string, initialSources:readonly Source[]=businessPack): DeliveryCase {
  return { schemaVersion: 1, opportunityId: id(opportunityId), name: text(name, '商机名称', 500), salesOwnerId: id(memberId), version: 0, simulated: false,
    sources: clone([...initialSources]), requirements: [], artifacts: [], quotes: [], commitment: null, receivedAt: null, answers: {}, results: {}, acceptance: null, serviceOwnerId:null, serviceHandover: null, operations: [] };
}
export function statusOf(s: DeliveryCase): { sales: string; delivery: string } {
  return { sales: s.commitment ? '已确认成交版本' : s.artifacts.some(a => a.kind === 'solution') ? '方案中' : '沟通中',
    delivery: s.serviceHandover ? '已移交服务' : s.acceptance ? '已验收，待服务移交' : !s.commitment ? '未启动' : !s.receivedAt ? '待实施接收' : Object.keys(s.results).length === 4 ? '待客户验收' : '实施中' };
}
export function prepare(s: DeliveryCase, purpose: Purpose) {
  oneOf(purpose, purposes);
  const questions = purpose === 'customer'
    ? [...s.requirements.filter(r => !r.confirmed).map(r => `待确认：${r.text}`), ...(!s.requirements.length&&!isPresales(s) ? ['本期范围、客户确认人及排除项尚待核对。'] : [])]
    : survey.filter(q => !s.answers[q.id]).map(q => q.title);
  const kinds: DocumentKind[] = purpose === 'customer' ? (confirmed(s) ? ['solution','scope','handover'] : ['initial']) : purpose === 'implementation' ? ['blueprint','plan'] : ['acceptance','service'];
  // 每类只带最新已保存材料，供续写复用；其 basis 仍保留，不能冒充当前确认或成交版本。
  const relevant:DocumentKind[]=purpose==='customer'?['initial','solution','scope','handover']:purpose==='implementation'?['blueprint','plan']:['blueprint','plan','acceptance','service'];
  const existingMaterials=relevant.flatMap(kind=>{const latest=s.artifacts.filter(d=>d.kind===kind).at(-1);return latest?[clone(latest)]:[];});
  return { opportunityId: s.opportunityId, name:s.name, basis: s.version, purpose, kinds, questions, sources: clone(currentSources(s.sources)), existingMaterials, acceptance:clone(s.acceptance), serviceHandover:clone(s.serviceHandover), requirements: clone(s.commitment?.requirements ?? s.requirements), answers: clone(s.answers), commitment: clone(s.commitment), results: clone(s.results), status: statusOf(s) };
}
/** 这是可直接编辑的结构化模板，不声称调用过模型；Agent 另行产出候选。 */
export function structuredCandidate(s: DeliveryCase, purpose: Purpose): Candidate {
  const p = prepare(s, purpose), evidence = s.sources.filter(v => ['customer','simulated'].includes(v.kind));
  check(evidence.length, '请先添加客户沟通资料。');
  const base = [
    `业务目标：${s.name}`,
    ...p.requirements.map(r => `${r.included ? '本期范围' : '本期排除'}：${r.text}${r.confirmed ? '（已登记确认）' : '（待确认）'}`),
    ...Object.entries(s.answers).map(([key,v]) => `${survey.find(q=>q.id===key)?.title ?? key} ${v.text}`),
    ...(p.questions.length ? ['待补事项：', ...p.questions] : []),
    '产品能力参考企企官方资料；具体版本、接口、工期及商业条件以双方确认资料为准。',
  ].join('\n');
  const additions: Record<DocumentKind,string> = {
    initial: '建议先梳理项目、合同、工时和项目成本核对场景，再确认试点边界。本稿用于首次沟通，不构成交付承诺。',
    solution: '围绕已确认的业务范围说明现状、目标、拟用能力、客户配合、边界与验收方式。请补充逐项业务映射并核对版本。',
    scope: '以上包含项与排除项需随合同核对。新诉求应另行确认，不静默扩大范围。',
    handover: '移交内容：准确方案、范围和报价；客户目标与确认人；未决事项和客户配合。具体成交引用在确认交接时冻结。',
    blueprint: '将成交范围映射到业务角色、流程、规则和可核对结果；未答问题保留待确认，不默认采用行业惯例。',
    plan: '建议安排：蓝图核对 → 业务测试 → 关键用户培训 → 试运行核对 → 客户验收。责任人和日期需要顾问与客户确认。',
    acceptance: `核对成交范围与实际结果：\n${Object.entries(resultLabels).map(([key,label])=>`${label}：${s.results[key as keyof typeof resultLabels]?.text ?? '尚无结果依据'}`).join('\n')}\n本稿不代表客户已验收。`,
    service: '服务移交需包含准确范围、操作与培训资料、遗留问题、联系人及处理责任。客户验收和服务接收分别登记。',
  };
  return validateCandidate(s,{ opportunityId:s.opportunityId, basis:s.version, purpose, questions:p.questions, documents:p.kinds.map(kind=>({ kind, title:`${documentLabels[kind]}${s.simulated ? '（模拟）' : ''}`, content:`${base}\n\n${additions[kind]}`, sourceIds:[...new Set(['official-it', ...evidence.map(v=>v.id)])].slice(0,20) })) });
}
/** 局部返修只补回当前有效的伴随稿；首次缺件或依据已变时仍由完整性门禁拒绝。 */
export function completeCandidate(s:DeliveryCase,value:unknown):Candidate {
  const v=object(value,['opportunityId','basis','purpose','documents','questions','changes']);
  if(v.opportunityId!==s.opportunityId||v.basis!==s.version)return validateCandidate(s,value);
  const documents=list(v.documents,8),purpose=oneOf(v.purpose,purposes),allowed=prepare(s,purpose).kinds;
  const hasChanges=v.changes&&Object.values(object(v.changes)).some(rows=>Array.isArray(rows)&&rows.length);
  if(!documents.length||hasChanges)return validateCandidate(s,value);
  const completed=[...documents];
  for(const kind of allowed) {
    if(documents.some(d=>object(d).kind===kind))continue;
    const old=s.artifacts.filter(d=>d.kind===kind).at(-1);
    if(old&&old.requirementsKey===requirementsKey(s)&&(purpose!=='acceptance'||old.resultKey===JSON.stringify(s.results)))completed.push({kind:old.kind,title:old.title,content:old.content,sourceIds:[...old.sourceIds],...(old.sourceBindings!==undefined?{sourceBindings:clone(old.sourceBindings)}:{})});
  }
  return validateCandidate(s,{...v,documents:completed});
}
export function validateCandidate(s: DeliveryCase, value: unknown): Candidate {
  const v = object(value,['opportunityId','basis','purpose','documents','questions','changes']);
  check(v.opportunityId === s.opportunityId, '候选不属于当前业务。'); check(v.basis === s.version, '业务资料已变化，请重新准备；当前候选未采用。');
  const purpose = oneOf(v.purpose, purposes), allowed = prepare(s, purpose).kinds;
  const documents: Draft[] = list(v.documents, 8).map(value=>{
    const d=object(value,['kind','title','content','sourceIds','sourceBindings']), kind=oneOf(d.kind,documentKinds);
    check(allowed.includes(kind), '候选材料与当前准备阶段不一致。');
    const ids=sourceIds(s,d.sourceIds); check(ids.some(i=>['customer','simulated'].includes(source(s,i).kind)), '候选需要引用当前客户资料。');
    text(d.content,'材料内容',18000);
    return {kind,title:text(d.title,'材料名称',160),content:d.content as string,sourceIds:ids,...(d.sourceBindings!==undefined?{sourceBindings:parseSourceBindings(d.sourceBindings)}:{})};
  });
  check(new Set(documents.map(d=>d.kind)).size === documents.length, '候选材料重复。');
  check(!documents.length || allowed.every(kind=>documents.some(d=>d.kind===kind)),'本阶段材料不完整，请补齐所需方案与移交内容。');
  for(const doc of documents)Object.assign(doc,normalizeRevisionDraft(s,doc));
  for(const doc of documents){const unchanged=s.artifacts.some(old=>old.kind===doc.kind&&old.title===doc.title&&old.content===doc.content&&JSON.stringify(old.sourceIds)===JSON.stringify(doc.sourceIds));if(!unchanged)check(doc.sourceIds.every(key=>!source(s,key).recordSource||currentSources(s.sources).some(row=>row.id===key)),'修改后的文书不能引用已更新的旧原文版本。');}
  const changes=validateChanges(s,v.changes);
  check(documents.length || Object.values(changes).some(rows=>rows.length),'请至少提供材料或有依据的整理建议。');
  return { opportunityId:s.opportunityId, basis:s.version, purpose, documents, questions:list(v.questions,20).map(q=>text(q,'待补问题',500)),...(Object.keys(changes).length?{changes}:{}) };
}
/** 编辑基准复用候选的既有规范化，避免历史人工稿缺少模拟前缀造成虚假的原文不符。 */
export function normalizeRevisionDraft(s:DeliveryCase,doc:Draft):Draft {
  const leading=doc.content.length-doc.content.trimStart().length;
  const normalized:Draft={kind:doc.kind,title:doc.title.trim(),content:doc.content.trim(),sourceIds:[...doc.sourceIds],...(doc.sourceBindings!==undefined?{sourceBindings:doc.sourceBindings.map(b=>({...b,start:b.start-leading,end:b.end-leading}))}:{})};
  if(s.simulated){if(!normalized.title.includes('模拟'))normalized.title+='（模拟）';if(!normalized.content.startsWith('【模拟练习】'))Object.assign(normalized,retainSourceBindings(normalized,`【模拟练习】客户、商业条件与执行回执请按模拟性质核对。\n${normalized.content}`));}
  return normalized;
}
function validateChanges(s:DeliveryCase,value:unknown):CandidateChanges {
  if(value===undefined)return {};
  const v=object(value,['requirements','answers','results']),output:CandidateChanges={};
  for(const key of ['requirements','answers','results'] as const) {
    if(v[key]===undefined)continue;
    const seen=new Set<string>();
    const rows=list(v[key],key==='requirements'?10:key==='answers'?3:4).map(value=>{
      const a=object(value,key==='requirements'?['id','text','included','sourceId','evidence']:key==='answers'?['id','text','sourceId','evidence']:['kind','text','sourceId','evidence']);
      const src=source(s,a.sourceId,true),evidence=text(a.evidence,'原文引文',2000);check(currentSources(s.sources).some(v=>v.id===src.id),'整理建议不能使用已更新的旧原文版本。');
      check(src.text.includes(evidence),'建议的原文引文不存在，请重新核对来源。');
      const identity=key==='results'?oneOf(a.kind,Object.keys(resultLabels)):id(a.id);
      check(!seen.has(identity),'整理建议有重复条目。');seen.add(identity);
      if(key==='answers')oneOf(identity,survey.map(q=>q.id));
      if(key==='requirements')check(typeof a.included==='boolean','请明确建议包含或排除。');
      return {text:text(a.text,'整理内容',key==='requirements'?1000:2000),sourceId:src.id,evidence,...(key==='results'?{kind:identity}:{id:identity}),...(key==='requirements'?{included:a.included}:{})};
    });
    Object.assign(output,{[key]:rows});
  }
  return output;
}
function setRequirement(s:DeliveryCase,value:unknown) {
  check(!s.commitment,'成交范围已冻结，新增诉求请记录为资料并另行确认变更。');
  const r=object(value,['id','text','included','sourceIds']);check(typeof r.included==='boolean','请明确包含或排除。');
  const next={id:id(r.id),text:text(r.text,'需求',1000),included:r.included,sourceIds:sourceIds(s,r.sourceIds),confirmed:false};
  const index=s.requirements.findIndex(r=>r.id===next.id);
  if(index<0){check(s.requirements.length<40,'最多40条需求。');s.requirements.push(next);}else s.requirements[index]=next;
}
function setAnswers(s:DeliveryCase,value:unknown) {
  const answers=object(value,survey.map(q=>q.id));check(Object.keys(answers).length,'请填写至少一个待补问题。');
  for(const [key,value] of Object.entries(answers)){const a=object(value,['text','sourceId']);s.answers[key]={text:text(a.text,'调研回答',2000),sourceId:source(s,a.sourceId,true).id};}
}
function setResult(s:DeliveryCase,v:Record<string,unknown>,actor:Actor) {
  check(!s.acceptance,'已经验收，历史结果不能覆盖。');const kind=oneOf(v.kind,Object.keys(resultLabels) as (keyof typeof resultLabels)[]);
  check(s.artifacts.some(d=>d.kind==='blueprint') && s.artifacts.some(d=>d.kind==='plan'),'请先保存蓝图与实施安排。');
  check(survey.every(q=>s.answers[q.id]),'仍有待补调研问题。');s.results[kind]={text:text(v.text,'实际结果',2000),sourceId:source(s,v.sourceId,true).id,at:actor.now};
}
function quote(s: DeliveryCase, v: Record<string,unknown>, at: string): Quote {
  check(confirmed(s), '请先确认本期范围，再保存报价。'); source(s,v.priceSourceId,true);
  const lines: QuoteLine[] = list(v.lines,30).map(value=>{
    const l=object(value,['name','quantity','unit','unitCents']); return { name:text(l.name,'项目名称',160), quantity:integer(l.quantity,'数量',1,100000), unit:text(l.unit,'单位',20), unitCents:integer(l.unitCents,'单价（分）') };
  });
  check(lines.length,'报价至少需要一行。');
  const taxBasisPoints=integer(v.taxBasisPoints,'税率（万分比）',0,10000);
  const subtotalCents=lines.reduce((sum,l)=>sum+l.unitCents*l.quantity,0); integer(subtotalCents,'未税合计',0,100000000000);
  const taxCents=Number((BigInt(subtotalCents)*BigInt(taxBasisPoints)+5000n)/10000n);
  return { id:`quote-${s.version+1}`, title:text(v.title,'报价名称',160), lines, taxBasisPoints, subtotalCents, taxCents, totalCents:subtotalCents+taxCents,
    priceSourceId:id(v.priceSourceId), simulated:s.simulated || source(s,v.priceSourceId).kind==='simulated', createdAt:at, requirementsKey:requirementsKey(s) };
}
const commandKeys: Record<Command['type'], string[]> = {
  practice:[], 'assign-service':['ownerId'], 'confirm-requirements':['ids','sourceId'], revise:['artifactId','title','content','sourceIds','sourceBindings'],
  source:['source'], sources:['sources','selectedStandardId'], standard:['sourceId'], requirement:['requirement'], 'confirm-requirement':['id','sourceId'], adopt:['candidate'], quote:['title','lines','taxBasisPoints','priceSourceId'],
  commit:['solutionId','scopeId','handoverId','quoteId','contractSourceId','deliveryOwnerId'], receive:[], answers:['answers'], result:['kind','text','sourceId'], accept:['contact','date','sourceId'], 'service-handover':['ownerId','sourceId'],
};
export function transition(current: DeliveryCase, input: unknown, actor: Actor): DeliveryCase {
  const raw=object(input), type=oneOf(raw.type,Object.keys(commandKeys) as Command['type'][]), v=object(input,['type',...commandKeys[type]]);
  id(actor.memberId); check(!Number.isNaN(Date.parse(actor.now)), '执行时间不合法。');
  if(isPresales(current))check(['source','sources','standard','revise','adopt'].includes(type),'首版只保存售前资料与方案，不执行成交、实施或验收操作。');
  const s=clone(current);
  switch(type) {
    case 'practice': {
      sales(s,actor);check(s.version===0,'模拟演练只能在尚未建立工作的商机中明确启用。');
      s.simulated=true;s.sources.push(...scenario.sources.map(parseSource));s.requirements=scenario.requirements.map(r=>({...r,confirmed:false}));break;
    }
    case 'source':case 'sources': {
      check(actor.memberId===s.salesOwnerId || actor.memberId===s.commitment?.deliveryOwnerId || actor.memberId===s.serviceOwnerId,'请由当前业务负责人添加资料。');
      const entries=type==='source'?[parseSource(v.source)]:list(v.sources,100).map(parseSource);check(entries.length>0,'请选择资料。');
      for(const entry of entries){check(!s.sources.some(a=>a.id===entry.id),'资料标识已存在，请添加新版本资料。');check(s.sources.length<100,'资料已达100份，请另行归档后再继续。');const active=current.sources.filter(source=>source.kind==='method').at(-1);if(isPresales(s)&&entry.kind==='method'&&active&&v.selectedStandardId===undefined)s.sources.splice(s.sources.findIndex(source=>source.id===active.id),0,entry);else s.sources.push(entry);s.simulated ||= entry.kind==='simulated';}
      const preferred=v.selectedStandardId===undefined?undefined:id(v.selectedStandardId);
      if(preferred&&isPresales(s)){const standard=s.sources.find(source=>source.id===preferred&&source.kind==='method');check(standard,'编写标准不可用。');s.sources=s.sources.filter(source=>source!==standard).concat(standard);}
      break;
    }
    case 'standard': {
      sales(s,actor);check(isPresales(s),'当前业务不是售前方案。');const standard=s.sources.find(source=>source.id===id(v.sourceId)&&source.kind==='method');check(standard,'请使用本商机可读的编写标准。');s.sources=s.sources.filter(source=>source!==standard).concat(standard);break;
    }
    case 'requirement': { sales(s,actor);setRequirement(s,v.requirement);break; }
    case 'confirm-requirement': {
      sales(s,actor); check(!s.commitment,'成交范围已冻结。'); const r=s.requirements.find(r=>r.id===id(v.id)); check(r,'需求不存在。');
      r.confirmationSourceId=source(s,v.sourceId,true).id; r.confirmed=true; break;
    }
    case 'confirm-requirements': {
      sales(s,actor);check(!s.commitment,'成交范围已冻结。');
      const ids=list(v.ids,40).map(id);check(ids.length && new Set(ids).size===ids.length,'请选择不重复的待确认范围。');
      const evidence=source(s,v.sourceId,true).id;
      for(const key of ids){const r=s.requirements.find(r=>r.id===key);check(r,'需求不存在。');r.confirmed=true;r.confirmationSourceId=evidence;}break;
    }
    case 'revise': {
      const original=s.artifacts.find(d=>d.id===id(v.artifactId));check(original,'原材料不存在，请刷新。');
      if(['initial','solution','scope','handover'].includes(original.kind))sales(s,actor);else delivery(s,actor);
      check(s.artifacts.length<100,'材料版本已达100份。');
      const revised=retainSourceBindings(original,text(v.content,'材料内容',18000));
      if(v.sourceBindings!==undefined){const raw=v.content as string,leading=raw.length-raw.trimStart().length;revised.sourceBindings=parseSourceBindings(v.sourceBindings).map(b=>({...b,start:b.start-leading,end:b.end-leading}));revised.sourceIds=sourceIds(s,v.sourceIds);}else check(v.sourceIds===undefined,'更新来源需同时提供对应原文绑定。');
      s.artifacts.push({...clone(original),...revised,id:`doc-${s.version+1}-0`,title:text(v.title,'材料名称',160),content:text(v.content,'材料内容',18000),authorId:actor.memberId,createdAt:actor.now,basis:s.version,requirementsKey:requirementsKey(s),resultKey:original.resultKey});break;
    }
    case 'adopt': {
      const c=validateCandidate(s,v.candidate); if(c.purpose==='customer') sales(s,actor); else delivery(s,actor);
      for(const r of c.changes?.requirements ?? []){sales(s,actor);setRequirement(s,{id:r.id,text:r.text,included:r.included,sourceIds:[r.sourceId]});}
      if(c.changes?.answers?.length){delivery(s,actor);setAnswers(s,Object.fromEntries(c.changes.answers.map(a=>[a.id,{text:a.text,sourceId:a.sourceId}])));}
      for(const r of c.changes?.results ?? []){delivery(s,actor);setResult(s,{kind:r.kind,text:r.text,sourceId:r.sourceId},actor);}
      check(s.artifacts.length+c.documents.length<=100,'材料版本已达100份，请保留现有版本并联系管理员。');
      s.artifacts.push(...c.documents.map((d,i)=>({...d,id:`doc-${s.version+1}-${i}`,authorId:actor.memberId,createdAt:actor.now,basis:s.version,requirementsKey:requirementsKey(s),resultKey:JSON.stringify(s.results)}))); break;
    }
    case 'quote': sales(s,actor); check(s.quotes.length<30,'报价版本最多30份。'); s.quotes.push(quote(s,v,actor.now)); break;
    case 'commit': {
      sales(s,actor); check(!s.commitment,'准确成交包已冻结，不能重新覆盖。'); check(confirmed(s),'需要确认本期范围。');
      const find=(key:string,kind:DocumentKind): Artifact=>{ const d=s.artifacts.find(d=>d.id===id(v[key]) && d.kind===kind); check(d,'请选择准确的方案、范围与交接材料。'); check(d.requirementsKey===requirementsKey(s),'需求确认后材料依据已变化，请重新准备。'); return clone(d); };
      const q=s.quotes.find(q=>q.id===id(v.quoteId)); check(q && q.requirementsKey===requirementsKey(s),'请选择与当前范围一致的报价版本。');
      s.commitment={solution:find('solutionId','solution'),scope:find('scopeId','scope'),handover:find('handoverId','handover'),quote:clone(q),requirements:clone(s.requirements),contractSourceId:source(s,v.contractSourceId,true).id,deliveryOwnerId:id(v.deliveryOwnerId),at:actor.now}; break;
    }
    case 'receive': delivery(s,actor,false); check(!s.receivedAt,'已接收，请刷新查看。'); s.receivedAt=actor.now; break;
    case 'answers': {delivery(s,actor);setAnswers(s,v.answers);break;}
    case 'result': {delivery(s,actor);setResult(s,v,actor);break;}
    case 'accept': {
      delivery(s,actor); check(!s.acceptance,'客户验收已登记，不能覆盖。'); check(Object.keys(resultLabels).every(k=>s.results[k as keyof typeof resultLabels]),'缺少实际结果依据，不能登记客户验收。');
      check(s.artifacts.some(d=>d.kind==='acceptance') && s.artifacts.some(d=>d.kind==='service'),'请先准备验收与服务移交材料。');
      check(['acceptance','service'].every(kind=>s.artifacts.some(d=>d.kind===kind && d.resultKey===JSON.stringify(s.results))),'验收材料未包含最新结果，请重新整理验收与移交。');
      const when=date(v.date); check(when<=actor.now.slice(0,10),'验收日期不能在未来。'); s.acceptance={contact:text(v.contact,'客户确认人',160),date:when,sourceId:source(s,v.sourceId,true).id,at:actor.now}; break;
    }
    case 'assign-service': {
      delivery(s,actor);check(s.acceptance,'请先登记客户验收。');check(!s.serviceHandover,'服务移交已登记。');s.serviceOwnerId=id(v.ownerId);break;
    }
    case 'service-handover': {
      check(s.acceptance,'请先登记客户验收。');check(!s.serviceHandover,'服务移交已登记。');
      check(v.ownerId===actor.memberId && actor.memberId===(s.serviceOwnerId ?? s.commitment?.deliveryOwnerId),'服务接收须由指定接收成员本人登记。');
      s.serviceHandover={ownerId:id(v.ownerId),sourceId:source(s,v.sourceId,true).id,at:actor.now}; break;
    }
  }
  s.version++; return s;
}
