import { getCurrentUser, getSetting, setSetting, kv } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk';
import writingReferences from '../../domain/authoring-references.json';
import { DeliveryStore, digest, checkSuggestion } from '../store.js';
import { platform, PlatformError } from '../platform.js';
import { bytes, check, id, list, object, oneOf, UserError } from '../../domain/validation.js';
import type { Purpose } from '../../domain/types.js';
import {finishPreflight,relatedMaterials} from '../../domain/preflight.js';
import type {Candidate,DeliveryCase,DocumentKind} from '../../domain/types.js';
import {prepare,normalizeRevisionDraft} from '../../domain/lifecycle.js';
import {prepareReviewReference,type ReviewReference} from '../../domain/document-review.js';
import {assertInitialRevision,editRevision,explicitRewrite,guardRevisionCorrections,revisionSession,type RevisionSession,type RevisionResult} from '../../domain/revision.js';
import {assertNoDocumentEdit,beginDocumentEdit,cancelDocumentEdit,documentEditReport,invalidateDocumentEdit} from '../document-edit.js';
import {DocumentPdfs} from '../document-pdf.js';
import {BusinessContextReader} from '../business-context.js';
import {CustomerSources} from '../customer-sources.js';
import {Presales} from '../presales.js';
import {activePresalesStandard,isPresales} from '../../domain/presales.js';
import type {Source} from '../../domain/types.js';
import {assertBoundTextPreserved,assertSourceBindings,composePresalesDraft,sourceFragments,retainSourceBindings} from '../../domain/source-bindings.js';
import type {Draft} from '../../domain/types.js';
import {currentSources} from '../../domain/record-sources.js';
import {PreparedMaterials} from '../prepared-materials.js';
import {reviewSemantics} from '../semantic-review.js';
import {openArtifactWorkspace,importArtifactWorkspace,stageWorkspaceCandidate,prepareWorkspaceFileReferences} from '../artifact-workspace.js';
import {artifactPdf} from '../artifact-pdf.js';

export function store(initialSources?:readonly Source[]):DeliveryStore {
  const memberId=getCurrentUser().workspaceMemberId;
  return new DeliveryStore({...platform,memberId:()=>memberId,now:()=>new Date().toISOString(),getSetting,
    inputStorage:kv,
    setSetting:(key,value,revision)=>setSetting(key,JSON.parse(JSON.stringify(value)) as JsonValue,{expectedRevision:revision}),},initialSources);
}
function candidateKey(opportunityId:unknown):string {return `candidate-v1:${id(getCurrentUser().workspaceMemberId)}:${id(opportunityId)}`;}
function customerSources(s:DeliveryStore):CustomerSources {return new CustomerSources(s,{...platform,memberId:()=>getCurrentUser().workspaceMemberId,now:()=>new Date().toISOString(),kv});}
interface Editing extends RevisionSession {editId:string;entry?:'workspace-draft';instruction?:string}
const ttl={ttlInSeconds:24*60*60};
function stage(state:DeliveryCase):Purpose {return !state.commitment?'customer':Object.keys(state.results).length===4?'acceptance':'implementation';}
function purposeFor(kind:DocumentKind):Purpose {return ['initial','solution','scope','handover'].includes(kind)?'customer':['blueprint','plan'].includes(kind)?'implementation':'acceptance';}
function baseline(state:DeliveryCase,local?:Candidate,purpose:Purpose=stage(state)):Candidate {
  check(!local||local.purpose===purpose,'材料不属于当前修改阶段。');
  return {opportunityId:state.opportunityId,basis:state.version,purpose,documents:prepare(state,purpose).kinds.flatMap(kind=>{const d=local?.documents.find(d=>d.kind===kind)??state.artifacts.filter(d=>d.kind===kind).at(-1);return d?[normalizeRevisionDraft(state,d)]:[];}),questions:local?.questions??[],...(local?.changes?{changes:local.changes}:{})};
}
async function putEditing(session:RevisionSession&{entry?:'workspace-draft';instruction?:string}):Promise<Editing> {
  const serialized=JSON.stringify(session);check(bytes(serialized)<=100000,'修改基准稿较长，请缩小本轮材料范围。');
  const editId=(await digest(serialized)).slice(0,24)+`-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,editing={...session,editId};
  await kv.set(`${candidateKey(session.baseline.opportunityId)}:edit:${editId}`,JSON.stringify(editing),ttl);
  await kv.set(`${candidateKey(session.baseline.opportunityId)}:active-edit`,editId,ttl);return editing;
}
async function editingFor(state:DeliveryCase,requested?:unknown):Promise<Editing> {
  await assertNoDocumentEdit(state.opportunityId);
  const active=await kv.get(`${candidateKey(state.opportunityId)}:active-edit`);
  if(requested!==undefined)check(active===id(requested),'修改会话已被更新，请重新发起本轮修改。');
  const raw=active?await kv.get(`${candidateKey(state.opportunityId)}:edit:${active}`):null;
  check(raw||requested===undefined,'修改会话已过期，请从当前稿重新发起。');
  if(raw){const session=JSON.parse(raw) as Editing;if(session.baseline.basis===state.version)return session;check(requested===undefined,'业务已变化，请重新发起修改。');}
  return putEditing(revisionSession(baseline(state),'patch',[]));
}
async function beginRevision(value:unknown) {
  const v=object(value,['opportunityId','candidate','references','text']),s=store(),state=await s.load(v.opportunityId);check(state,'请先添加本次客户资料。');
  check(typeof v.text==='string'&&v.text.length<=12000,'修改要求过长。');
  const rawRefs=list(v.references,8) as ReviewReference[],local=v.candidate&&!rawRefs.some(ref=>ref.type==='material')?checkSuggestion(state,v.candidate):undefined,refs=rawRefs.map(raw=>prepareReviewReference(state,local??null,raw));
  const targets=refs.map(ref=>{const value=ref.value;return ('artifactId' in value?state.artifacts.find(d=>d.id===value.artifactId)!.kind:value.kind) as DocumentKind;});
  const purpose=targets.length?purposeFor(targets[0]!):local?.purpose??stage(state);check(targets.every(kind=>purposeFor(kind)===purpose),'请一次修改同一阶段的材料。');
  for(const ref of refs)if(ref.type==='material'){const doc=state.artifacts.find(d=>d.id===ref.value.artifactId)!;check(state.artifacts.filter(d=>d.kind===doc.kind).at(-1)?.id===doc.id,'材料已有新稿，请从最新成果重新发起修改。');}
  const base=baseline(state,local,purpose);
  const mode=explicitRewrite(v.text)?'rewrite':'patch';
  const selected=rawRefs.length===1&&typeof rawRefs[0]?.value.excerpt==='string'?rawRefs[0].value.excerpt:undefined;
  check(!selected||selected.length<=800,'引用片段过长。');
  await invalidateDocumentEdit(state.opportunityId);
  const session=await putEditing(revisionSession(base,mode,[...new Set(targets.length?targets:base.documents.map(d=>d.kind))],mode==='patch'?selected:undefined));
  return {opportunityId:state.opportunityId,basis:state.version,purpose:base.purpose,name:state.name,editId:session.editId,mode:session.mode,rewriteKinds:session.rewriteKinds,references:refs};
}
export async function readPreparation(opportunityId:unknown,editId?:unknown) {
  const s=store(),state=await s.load(opportunityId);check(state,'请先建立当前商机的售前工作。');await s.assertFreshSources(state);const session=await editingFor(state,editId),p=prepare(state,session.baseline.purpose);
  const businessContext=(isPresales(state)||state.sources.some(s=>s.recordSource))?await new BusinessContextReader({...platform,now:()=>new Date().toISOString()}).overview({opportunityId:state.opportunityId}):undefined;
  return {...p,...(isPresales(state)?{standard:{...activePresalesStandard(state),status:'reference'},writingReferences,sourceFragments:await sourceFragments(state.sources)}:{}),...(businessContext?{businessContext}:{}),...(session.entry==='workspace-draft'?{newFile:true,existingMaterials:[],writingInstruction:session.instruction??'',referenceMaterials:p.existingMaterials.map(doc=>({kind:doc.kind,title:doc.title}))}:{newFile:false,existingMaterials:[...p.existingMaterials.map(old=>({...old,...session.baseline.documents.find(d=>d.kind===old.kind)})),...session.baseline.documents.filter(doc=>!p.existingMaterials.some(old=>old.kind===doc.kind))]}),revision:{editId:session.editId,mode:session.mode,rewriteKinds:session.rewriteKinds,documents:session.documents.map(row=>({...row,title:session.baseline.documents.find(d=>d.kind===row.kind)!.title,sourceIds:session.baseline.documents.find(d=>d.kind===row.kind)!.sourceIds})),questions:session.baseline.questions}};
}
/** 临时候选不承担正式保存；仅由获权成员的工具生成，采用仍须领域门禁和 CAS。 */
export async function startReview(value:unknown) {
  const s=store(),input=object(value,['opportunityId','basis','purpose','documents','questions','changes']),state=await s.load(input.opportunityId);check(state,'当前业务尚未建立。');await s.assertFreshSources(state);
  const session=await editingFor(state);
  if(isPresales(state)&&session.baseline.documents.length)check(false,`已有方案不能从初稿入口改写。请使用 edit-delivery，editId=${session.editId}；本轮全文许可为${session.rewriteKinds.join('、')||'无，仅可局部修改'}，按 read-delivery 的 revision 提交。`);
  let prepared:unknown=value;
  if(isPresales(state))prepared={...input,documents:await Promise.all(list(input.documents,8).map(async raw=>{const doc=object(raw,['kind','title','content','sourceIds','recommendation']);const {recommendation,...draft}=doc;return session.baseline.documents.some(old=>old.kind===doc.kind)?draft:composePresalesDraft(state.sources,draft as unknown as Draft,recommendation);} ))};
  const candidate=checkSuggestion(state,prepared);
  check(candidate.purpose===session.baseline.purpose,'请按当前修改会话的阶段处理材料。');
  assertInitialRevision(session.baseline,candidate);
  return stageReview(state,candidate,session);
}
export async function startEdit(value:unknown) {
  const v=object(value,['opportunityId','basis','editId','edits','rewrites','newDocuments','titles','citations']),state=await store().load(v.opportunityId);check(state&&state.version===v.basis,'业务已变化，请重新发起修改。');
  await store().assertFreshSources(state);
  const session=await editingFor(state,id(v.editId));
  const compile=async(raw:unknown)=>{const doc=object(raw,['kind','title','content','sourceIds','recommendation']);const {recommendation,...draft}=doc;return composePresalesDraft(state.sources,draft as unknown as Draft,recommendation);};
  const rewrites=isPresales(state)?await Promise.all(list(v.rewrites,8).map(compile)):v.rewrites,newDocuments=isPresales(state)?await Promise.all(list(v.newDocuments,8).map(compile)):v.newDocuments;
  const result=editRevision(session,{edits:v.edits,rewrites,newDocuments,titles:v.titles,citations:v.citations}),candidate=checkSuggestion(state,result.candidate);
  for(const doc of candidate.documents)await assertSourceBindings(state.sources,doc);
  for(const doc of candidate.documents){const row=result.documents.find(d=>d.kind===doc.kind);check(row,'修改单元缺失。');if(session.rewriteKinds.includes(doc.kind)||!session.baseline.documents.some(d=>d.kind===doc.kind))row.units=revisionSession({...candidate,documents:[doc]},'patch',[]).documents[0]!.units;else check(row.units.map(u=>u.text).join('')===doc.content,'请保留正文边界与模拟标记，不添加首尾空白。');}
  result.candidate=candidate;return stageReview(state,candidate,session,result);
}
async function stageReview(state:DeliveryCase,candidate:Candidate,session:Editing,result?:RevisionResult) {
  for(const doc of candidate.documents)await assertSourceBindings(state.sources,doc);
  const serialized=JSON.stringify(candidate);check(bytes(serialized)<=60000,'初稿较长，请分阶段准备。');
  const reviewId=(await digest(serialized)).slice(0,32)+`-${Date.now()}`;
  const revision=result??{candidate,documents:candidate.documents.map(doc=>({kind:doc.kind,units:revisionSession({...candidate,documents:[doc]},'patch',[]).documents[0]!.units}))};
  const context=JSON.stringify({...(session.entry==='workspace-draft'?{editorial:{instruction:session.instruction,scope:'新文件；按本轮文体和篇幅要求，不套用旧稿结构。'}}:{}),instruction:'这是内部复核，不是聊天分析。下一步直接调用 suggest-delivery，不在 assistant text 输出推理、自言自语、字段名或内部编号。请重新对照证据，实际修正无依据表述，再调用 suggest-delivery；没有修正则 corrections=[]。修正必须在允许单元内逐一提交，不能跨段或修改选区之外。四类检查必须全部完成。问题只保留来源中确实存在且影响范围/金额/工期/验收/责任的业务决策，不能把缺少证明转成新义务。',draft:candidate,editableUnits:revision.documents,authority:{requirements:state.commitment?.requirements??state.requirements,commitment:state.commitment,results:state.results,acceptance:state.acceptance,serviceHandover:state.serviceHandover,answers:state.answers},relatedMaterials:relatedMaterials(state),sources:currentSources(state.sources)});
  check(context.length<=16*8192&&bytes(context)<=192*1024,'复核上下文超限，尚未送审，请缩小本轮材料范围。');
  await kv.set(`${candidateKey(candidate.opportunityId)}:review:${reviewId}`,JSON.stringify({candidate,editId:session.editId,revision}),ttl);
  return {reviewId,context:context.match(/[\s\S]{1,8192}/g)??[]};
}
export async function finishReview(value:unknown) {
  const v=object(value,['opportunityId','basis','reviewId','corrections','checks','impacts','decisions']),s=store(),state=await s.load(v.opportunityId);check(state&&state.version===v.basis,'业务已变化，请重新读取并复核。');await s.assertFreshSources(state);
  const saved=await kv.get(`${candidateKey(v.opportunityId)}:review:${id(v.reviewId)}`);check(saved,'内部复核初稿不可用，请重新提交初稿。');
  const envelope=JSON.parse(saved) as {candidate:Candidate;editId:string;revision:RevisionResult};check(envelope.candidate&&envelope.editId,'复核基准已更新，请重新准备。');
  await editingFor(state,envelope.editId);guardRevisionCorrections(envelope.revision,v.corrections);
  const {candidate,review}=finishPreflight(state,envelope.candidate,{corrections:v.corrections,checks:v.checks,impacts:v.impacts,decisions:v.decisions});
  for(const doc of candidate.documents){const before=envelope.candidate.documents.find(d=>d.kind===doc.kind)!;assertBoundTextPreserved(before,doc.content);Object.assign(doc,retainSourceBindings({...before,sourceIds:doc.sourceIds},doc.content));await assertSourceBindings(state.sources,doc);}
  const checked=checkSuggestion(state,candidate);
  if(isPresales(state)){
    await reviewSemantics(state,checked.documents,review,platform);
    const latest=await s.load(state.opportunityId);check(latest&&latest.version===state.version,'资料已变化，请重新读取并复核。');await s.assertFreshSources(latest);await editingFor(latest,envelope.editId);
  }
  const serialized=JSON.stringify({schemaVersion:3,candidate:checked,review,editId:envelope.editId});check(bytes(serialized)<=100000,'送审稿和核对记录较长，请缩小本轮范围。');
  await kv.set(candidateKey(candidate.opportunityId),serialized,{ttlInSeconds:24*60*60});return checked;
}
async function candidateBundle(opportunityId:unknown) {
  const s=store();await s.load(opportunityId);const saved=await kv.get(candidateKey(opportunityId));if(!saved)return {candidate:null,review:null};
  const value=JSON.parse(saved);if(value.schemaVersion===3)check(await kv.get(`${candidateKey(opportunityId)}:active-edit`)===value.editId,'修改会话已更新，请等待本轮成果；当前校订保持不变。');
  const candidate=await s.suggest(value.schemaVersion>=2?value.candidate:value);
  return {candidate,review:value.schemaVersion>=2?value.review:null};
}
export default async function delivery(request:JsonValue):Promise<JsonValue> {
  try {
    const v=object(request,['action','payload']),s=store();let result:unknown;
    switch(v.action) {
      case 'prepare-workspace-file-references':result=await prepareWorkspaceFileReferences(v.payload);break;
      case 'artifact-workspace-open':result=await openArtifactWorkspace(s,v.payload);break;
      case 'artifact-workspace-import':result=await importArtifactWorkspace(s,v.payload);break;
      case 'artifact-workspace-stage':result=await stageWorkspaceCandidate(s,v.payload);break;
      case 'artifact-pdf-create':case 'artifact-pdf-status':result=await artifactPdf(v.payload,v.action==='artifact-pdf-create');break;
      case 'select-presales-standard': {const input=object(v.payload,['opportunityId','sourceId']),state=await s.load(input.opportunityId);check(state,'业务不可读。');result=activePresalesStandard(state).id===input.sourceId?state:await s.save({opportunityId:state.opportunityId,basis:state.version,operationId:`standard-${state.version}-${id(input.sourceId)}`,command:{type:'standard',sourceId:input.sourceId}});break;}
      case 'account-opportunities':result=await new BusinessContextReader({...platform,now:()=>new Date().toISOString()}).opportunitiesForAccount(v.payload);break;
      case 'skip-presales-file':result=await new PreparedMaterials(s,{...platform,kv,memberId:()=>getCurrentUser().workspaceMemberId}).skipFile(v.payload);break;
      case 'prepare-presales-material':result=await new PreparedMaterials(s,{...platform,kv,memberId:()=>getCurrentUser().workspaceMemberId}).prepare(v.payload);break;
      case 'sync-presales-materials':result=await new PreparedMaterials(s,{...platform,kv,memberId:()=>getCurrentUser().workspaceMemberId}).sync(v.payload);break;
      case 'exclude-presales-material':result=await new PreparedMaterials(s,{...platform,kv,memberId:()=>getCurrentUser().workspaceMemberId}).exclude(v.payload);break;
      case 'start-presales':case 'provide-presales-material':{
        const flow=new Presales(store([]),{...platform,now:()=>new Date().toISOString()});
        result=v.action==='start-presales'?await flow.start(v.payload):await flow.provide(v.payload);break;
      }
      case 'list': check(v.payload===undefined,'目录读取不接受额外参数。');result=await s.list();break;
      case 'search':result=await s.search(v.payload);break;
      case 'members':check(v.payload===undefined,'成员读取不接受额外参数。');result=await s.members();break;
      case 'load':result=await s.load(v.payload);break;
      case 'customer-source':result=await customerSources(s).capture(v.payload);break;
      case 'customer-source-pending':result=await customerSources(s).pending(v.payload);break;
      case 'use-record-source':result=await customerSources(s).use(v.payload);break;
      case 'context':case 'context-page':case 'context-source':{
        const reader=new BusinessContextReader({...platform,now:()=>new Date().toISOString()});
        try{result=v.action==='context'?await reader.read(v.payload):v.action==='context-page'?await reader.page(v.payload):await reader.source(v.payload);}
        catch(error){if(error instanceof PlatformError)throw new UserError(error.status===403||error.status===404?'当前成员无权查看该业务资料或资料已不存在。':'业务资料读取失败，请刷新重试。');throw error;}
        break;
      }
      case 'authorize':result=await s.authorize(v.payload);break;
      case 'begin-turn':await customerSources(s).refresh(v.payload);result=await s.authorize(v.payload);await kv.delete(`${candidateKey(v.payload)}:active-edit`);await invalidateDocumentEdit(v.payload);break;
      case 'begin-workspace-draft':{
        const input=object(v.payload,['opportunityId','text']);check(typeof input.text==='string'&&input.text.length<=12000,'起稿要求过长。');
        await customerSources(s).refresh(input.opportunityId);result=await s.authorize(input.opportunityId);
        const state=await s.load(input.opportunityId);check(state&&isPresales(state),'请从售前产物工作区发起新稿。');
        await invalidateDocumentEdit(state.opportunityId);
        await putEditing({...revisionSession({...baseline(state),documents:[],questions:[]},'patch',[]),entry:'workspace-draft',instruction:input.text});
        break;
      }
      case 'begin-revision':result=await beginRevision(v.payload);break;
      case 'begin-document-edit':result=await beginDocumentEdit(s,v.payload);break;
      case 'cancel-document-edit':result=await cancelDocumentEdit(s,v.payload);break;
      case 'document-edit-report':result=await documentEditReport(s,v.payload);break;
      case 'save':result=await s.save(v.payload);break;
      case 'export':{const file=await s.exportArtifact(v.payload);result={url:await platform.downloadUrl(file.path)};break;}
      case 'pdf-create':case 'pdf-status':{
        const pdfs=new DocumentPdfs(s,{memberId:()=>getCurrentUser().workspaceMemberId,now:()=>new Date().toISOString(),request:platform.request,getSetting,
          setSetting:(key,value,revision)=>setSetting(key,JSON.parse(JSON.stringify(value)) as JsonValue,{expectedRevision:revision})});
        result=v.action==='pdf-create'?await pdfs.create(v.payload):await pdfs.status(v.payload);break;
      }
      case 'prepare':case 'template': {
        const p=object(v.payload,['opportunityId','purpose']),purpose=oneOf(p.purpose,['customer','implementation','acceptance']) as Purpose;
        result=v.action==='prepare'?await s.preparation(p.opportunityId,purpose):await s.template(p.opportunityId,purpose);break;
      }
      case 'candidate': {
        // 即使临时没有候选，也先检查当前根记录；不从 KV 绕过撤权。
        result=(await candidateBundle(v.payload)).candidate;break;
      }
      case 'reviewed-candidate':result=await candidateBundle(v.payload);break;
      default:check(false,'不支持的售前交付操作。');
    }
    return JSON.parse(JSON.stringify(result)) as JsonValue;
  } catch(error) {
    if(error instanceof UserError || error instanceof PlatformError) return {error:error.message};
    throw error;
  }
}
