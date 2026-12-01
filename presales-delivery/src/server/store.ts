import {assertSourceBindings} from '../domain/source-bindings.js';
import { documentHtml } from '../domain/document.js';
import {internalReferences} from '../domain/document-review.js';
import { completeCandidate, createCase, prepare, structuredCandidate, transition } from '../domain/lifecycle.js';
import { bytes, check, clone, id, integer, object, oneOf, text } from '../domain/validation.js';
import type { Candidate, DeliveryCase, Purpose, Source } from '../domain/types.js';
import {activePresalesStandard,isPresales} from '../domain/presales.js';
import {verifyRecordSources} from './record-sources.js';
import {verifyInputSources} from './input-evidence.js';

const settingKey='delivery-heads-v1';
export const limits={snapshotBytes:192*1024,indexBytes:48*1024,responseBytes:256*1024};
interface Head { fileId:string; hash:string; version:number }
interface Index { schemaVersion:1; heads:Record<string,Head> }
interface Setting { value:unknown; revision:number }
interface RecordData { objectSlug:string; recordId:string; displayLabel:string }
interface FileData { fileId:string; objectSlug:string; recordId:string; name:string; mimeType:string; sizeBytes:number }
interface Envelope { schemaVersion:1; opportunityId:string; previous:Head|null; state:DeliveryCase }
/** 替身只能放在公开传输/可信身份边界；领域和发布检查在测试中照常执行。 */
export interface Ports {
  memberId():string; now():string;
  request<T>(path:string, method?:string, body?:unknown, key?:string):Promise<T>;
  download(path:string):Promise<string>;
  getSetting(key:string):Promise<Setting>;
  setSetting(key:string,value:Index,revision:number):Promise<unknown>;
  /** 复用现有加密App KV；调用方按可信成员构造键，不接受浏览器传入的成员。 */
  inputStorage?:{get(key:string):Promise<string|null>;set(key:string,value:string):Promise<unknown>};
}
export async function digest(value:string):Promise<string> {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)); return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
function canonical(value:unknown):string {
  if(Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if(value && typeof value==='object') return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
function head(value:unknown):Head {
  const v=object(value,['fileId','hash','version']); check(typeof v.hash==='string' && /^[a-f0-9]{64}$/.test(v.hash),'版本校验信息不合法。');
  return {fileId:id(v.fileId),hash:v.hash,version:integer(v.version,'业务版本',1,10000)};
}
function readIndex(value:unknown):Index {
  if(value===null) return {schemaVersion:1,heads:{}};
  const v=object(value,['schemaVersion','heads']); check(v.schemaVersion===1,'App 索引版本不兼容。');
  const heads=object(v.heads), output:Index={schemaVersion:1,heads:{}};
  check(bytes(JSON.stringify(value))<=limits.indexBytes,'App 索引超限，请联系管理员。');
  for(const [key,ref] of Object.entries(heads)) output.heads[id(key)]=head(ref);
  return output;
}
const sameHead=(a:Head|undefined,b:Head|undefined)=>a?.version===b?.version && a?.hash===b?.hash && a?.fileId===b?.fileId;
function fileRoot(opportunityId:string):string { return `/objects/opportunities/records/${id(opportunityId)}/files`; }
function validateState(value:unknown, opportunityId:string, version:number):DeliveryCase {
  const s=object(value,['schemaVersion','opportunityId','name','salesOwnerId','version','simulated','sources','requirements','artifacts','quotes','commitment','receivedAt','answers','results','acceptance','serviceOwnerId','serviceHandover','operations']);
  check(s.schemaVersion===1 && s.opportunityId===opportunityId && s.version===version && typeof s.simulated==='boolean','业务快照身份或版本不匹配。');
  text(s.name,'商机名称',500); id(s.salesOwnerId);
  for(const [key,max] of [['sources',100],['requirements',40],['artifacts',100],['quotes',30],['operations',200]] as const) check(Array.isArray(s[key]) && (s[key] as unknown[]).length<=max,'业务快照结构损坏。');
  object(s.answers); object(s.results);
  return s as unknown as DeliveryCase;
}
/** 只用于本次已经授权读到的状态；不提供读取、身份或持久化能力。 */
export function checkSuggestion(state:DeliveryCase,value:unknown):Candidate {
  const candidate=completeCandidate(state,value);
  if(isPresales(state)){
    check(candidate.purpose==='customer'&&!Object.values(candidate.changes??{}).some(rows=>rows.length),'首版只准备售前方案，不登记需求确认、实施或验收。');
    for(const doc of candidate.documents){
      check(doc.kind==='initial','首版每轮只准备一份售前方案。');
      check(doc.sourceIds.includes(activePresalesStandard(state).id),'方案须关联本次使用的写作标准。');
      check(doc.sourceIds.some(key=>state.sources.some(s=>s.id===key&&s.kind==='official')),'请先提供产品或解决方案文档，再准备能力匹配方案。');
    }
  }
  for(const doc of candidate.documents) {
    const leaked=internalReferences(`${doc.title}\n${doc.content}`,state.sources,state.artifacts);
    check(!leaked.length,`《${doc.title}》正文含内部编号。请将其改为可读资料名称：${leaked.slice(0,4).map(row=>`《${row.title}》`).join('、')}，保留 sourceIds 元数据后重新提交。`);
  }
  return candidate;
}
export class DeliveryStore {
  constructor(private readonly ports:Ports,private readonly initialSources?:readonly Source[]) {}
  private inputKey(sourceId:string):string {return `input-source-v1:${id(this.ports.memberId())}:${id(sourceId)}`;}
  private async restoreInputs(state:DeliveryCase):Promise<DeliveryCase> {
    for(let i=0;i<state.sources.length;i++){
      const row=state.sources[i]!;if(!row.inputReference&&!row.materialReference)continue;
      const saved=await this.ports.inputStorage?.get(this.inputKey(row.id));check(saved,'此文档来源不属于当前成员或已不可用，请重新提供文档。');
      const source=JSON.parse(saved) as Source;
      check(source.id===row.id&&source.kind===row.kind&&source.title===row.title,'文档来源定位不一致。');
      if(row.materialReference){check(!row.inputReference&&!source.inputReference&&source.materialReference&&JSON.stringify(row.materialReference)===JSON.stringify(source.materialReference)&&row.text==='','整理资料来源定位不一致。');state.sources[i]=source;continue;}
      check(source.inputReference,'文档来源定位缺失。');
      const locator=clone(source.inputReference);locator.reference.quote='';
      check(JSON.stringify(locator)===JSON.stringify(row.inputReference)&&row.text==='','文档来源快照包含未获权正文或错误定位。');
      state.sources[i]=source;
    }
    return state;
  }
  private async storedInputs(state:DeliveryCase):Promise<DeliveryCase> {
    const persisted=clone(state);
    for(const row of persisted.sources){
      if(!row.inputReference&&!row.materialReference)continue;
      check(this.ports.inputStorage,'文档来源存储不可用，本次尚未保存。');
      await this.ports.inputStorage.set(this.inputKey(row.id),JSON.stringify(row));
      // 商机附件是共享输出位置，不能复制尚未共享的原件摘录。
      row.text='';if(row.inputReference)row.inputReference.reference.quote='';
    }
    return persisted;
  }
  private async root(value:unknown):Promise<RecordData> {
    id(this.ports.memberId()); const recordId=id(value);
    const record=await this.ports.request<RecordData>(`/objects/opportunities/records/${recordId}`);
    check(record.objectSlug==='opportunities' && record.recordId===recordId,'商机身份不匹配。'); text(record.displayLabel,'商机名称',500); return record;
  }
  async search(value:unknown) {
    id(this.ports.memberId()); const q=text(value,'商机关键词',100);
    const page=await this.ports.request<{items:RecordData[]}>('/objects/opportunities/records/search','POST',{query:q,limit:10});
    return page.items.map(r=>{check(r.objectSlug==='opportunities','商机查询返回错误对象。');return {recordId:id(r.recordId),displayLabel:text(r.displayLabel,'商机名称',500)};});
  }
  async members() {
    id(this.ports.memberId()); const page=await this.ports.request<{items:{id:string;displayName:string;status:string}[];nextCursor:string|null}>('/members?status=active&limit=100');
    return {items:page.items.filter(m=>m.status==='active').map(m=>({id:id(m.id),displayName:text(m.displayName,'成员姓名',160)})),more:!!page.nextCursor};
  }
  private async index():Promise<{index:Index;revision:number}> {
    const setting=await this.ports.getSetting(settingKey); return {index:readIndex(setting.value),revision:integer(setting.revision,'配置版本')};
  }
  private async readFile(opportunityId:string,ref:Head):Promise<DeliveryCase> {
    const path=`${fileRoot(opportunityId)}/${ref.fileId}`;
    const [meta,serialized]=await Promise.all([this.ports.request<FileData>(path),this.ports.download(`${path}/download`)]);
    check(meta.fileId===ref.fileId && meta.recordId===opportunityId && meta.objectSlug==='opportunities' && meta.mimeType==='text/plain' && meta.name===`${ref.hash}.txt` && meta.sizeBytes>0 && meta.sizeBytes<=limits.snapshotBytes,'业务附件身份、类型或尺寸不匹配。');
    check(bytes(serialized)===meta.sizeBytes && await digest(serialized)===ref.hash,'业务附件校验失败，未读取损坏内容。');
    let parsed:unknown;try{parsed=JSON.parse(serialized);}catch{check(false,'业务附件不是有效 JSON。');}
    const envelope=object(parsed,['schemaVersion','opportunityId','previous','state']); check(envelope.schemaVersion===1 && envelope.opportunityId===opportunityId,'附件不属于当前商机。');
    if(envelope.previous!==null) {const previous=head(envelope.previous);check(previous.version===ref.version-1,'历史版本链损坏。');}
    else check(ref.version===1,'历史版本引用缺失。');
    return this.restoreInputs(validateState(envelope.state,opportunityId,ref.version));
  }
  async load(value:unknown):Promise<DeliveryCase|null> {
    const [root,{index}]=await Promise.all([this.root(value),this.index()]),ref=index.heads[root.recordId];
    const state=ref?await this.readFile(root.recordId,ref):null;if(state){await verifyRecordSources(root.recordId,state.sources,this.ports);await verifyInputSources(state.sources,this.ports);}return state;
  }
  async list() {
    const {index}=await this.index(), items:{opportunityId:string;name:string;version:number}[]=[];
    // 先逐个核对根授权；不可读项既不返回标题，也不下载正文。
    for(const key of Object.keys(index.heads)) {
      try { const root=await this.root(key); items.push({opportunityId:key,name:root.displayLabel,version:index.heads[key]!.version}); }
      catch(error) {if(!(error && typeof error==='object' && 'status' in error && [403,404].includes(Number(error.status)))) throw error;}
      if(items.length===50) break;
    }
    return {items,more:Object.keys(index.heads).length>50};
  }
  async preparation(opportunityId:unknown,purpose:Purpose) {
    const state=await this.load(opportunityId);check(state,'请先建立当前商机的售前工作。');
    return prepare(state,oneOf(purpose,['customer','implementation','acceptance']));
  }
  async currentPreparation(opportunityId:unknown) {
    const state=await this.load(opportunityId);check(state,'请先建立当前商机的售前工作。');
    const purpose:Purpose=!state.commitment?'customer':Object.keys(state.results).length===4?'acceptance':'implementation';
    await verifyRecordSources(state.opportunityId,state.sources,this.ports,true);
    return prepare(state,purpose);
  }
  async assertFreshSources(state:DeliveryCase):Promise<void> {await verifyRecordSources(state.opportunityId,state.sources,this.ports,true);await verifyInputSources(state.sources,this.ports);}
  /** 无引用消息只准备获权身份和版本；事实正文由 Agent 读取，避免在 Host 准备期限内重复下载。 */
  async authorize(opportunityId:unknown) {
    const [root,setting]=await Promise.all([this.root(opportunityId),this.index()]);
    const ref=setting.index.heads[root.recordId];check(ref,'请先添加本次客户资料。');
    return {opportunityId:root.recordId,name:root.displayLabel,basis:ref.version};
  }
  async template(opportunityId:unknown,purpose:Purpose):Promise<Candidate> {
    const state=await this.load(opportunityId);check(state,'请先建立当前商机的售前工作。');return structuredCandidate(state,purpose);
  }
  async suggest(value:unknown):Promise<Candidate> {
    const v=object(value,['opportunityId','basis','purpose','documents','questions','changes']);
    const state=await this.load(v.opportunityId);check(state,'当前业务尚未建立。');
    const candidate=checkSuggestion(state,value);for(const doc of candidate.documents)await assertSourceBindings(state.sources,doc);return candidate;
  }
  async exportArtifact(value:unknown) {
    const v=object(value,['opportunityId','artifactId']),state=await this.load(v.opportunityId);check(state,'业务不可读。');
    const doc=state.artifacts.find(d=>d.id===id(v.artifactId));check(doc,'材料不存在，请刷新。');
    const html=documentHtml(doc.title,doc.content,doc.sourceIds.map(key=>state.sources.find(s=>s.id===key)?.title ?? key));
    const hash=await digest(html),name=`material-${doc.id}.html`,form=new FormData();form.append('file',new Blob([html],{type:'text/html'}),name);
    const uploaded=await this.ports.request<FileData>(fileRoot(state.opportunityId),'POST',form,`pd-export-${hash}`);
    check(uploaded.recordId===state.opportunityId && uploaded.objectSlug==='opportunities' && uploaded.mimeType==='text/html' && uploaded.name===name && uploaded.sizeBytes===bytes(html),'导出附件核对未通过。');
    return {fileId:id(uploaded.fileId),path:`${fileRoot(state.opportunityId)}/${id(uploaded.fileId)}/download`};
  }
  async save(value:unknown):Promise<DeliveryCase> {
    const v=object(value,['opportunityId','basis','operationId','command']);
    const root=await this.root(v.opportunityId), operationId=id(v.operationId), memberId=id(this.ports.memberId());
    const basis=integer(v.basis,'业务版本',0,10000), requestHash=await digest(canonical({opportunityId:root.recordId,basis,command:v.command}));
    const setting=await this.index(), previous=setting.index.heads[root.recordId];
    const state=previous ? await this.readFile(root.recordId,previous) : createCase(root.recordId,root.displayLabel,memberId,this.initialSources);
    await verifyRecordSources(root.recordId,state.sources,this.ports);
    await verifyInputSources(state.sources,this.ports);
    const repeated=state.operations.find(o=>o.id===operationId);
    if(repeated){check(repeated.requestHash===requestHash && repeated.memberId===memberId,'相同保存标识的内容或成员不同，请重新核对。');return state;}
    check(state.version===basis,'业务资料已变化，请刷新核对；本次输入尚未保存。');
    check(state.operations.length<200,'本业务已达200次保存上限，现有材料完整保留，请联系管理员。');
    const command=object(v.command); check(command.type!=='commit' || typeof command.deliveryOwnerId==='string','请选择实施负责人。');
    if(command.type==='commit' || command.type==='assign-service') {
      const owner=command.type==='commit' ? command.deliveryOwnerId : command.ownerId;
      const member=await this.ports.request<{id:string;status:string}>(`/members/${id(owner)}`);
      check(member.id===owner && member.status==='active','负责人不在当前有效成员目录。');
    }
    if(command.type==='adopt')await this.assertFreshSources(state);
    if(command.type==='adopt'){const checked=checkSuggestion(state,command.candidate);for(const doc of checked.documents){await assertSourceBindings(state.sources,doc);}}
    const next=transition(state,command,{memberId,now:this.ports.now()});
    if(command.type==='source'||command.type==='sources')await verifyRecordSources(root.recordId,next.sources.filter(s=>!state.sources.some(old=>old.id===s.id)),this.ports,true);
    await verifyInputSources(next.sources,this.ports);
    for(const doc of next.artifacts.slice(state.artifacts.length))await assertSourceBindings(next.sources,doc);
    next.operations.push({id:operationId,requestHash,memberId});
    const envelope:Envelope={schemaVersion:1,opportunityId:root.recordId,previous:previous ?? null,state:await this.storedInputs(next)}, serialized=JSON.stringify(envelope);
    check(bytes(serialized)<=limits.snapshotBytes,'业务材料已超过192 KiB，本次未保存；请精简新稿或另行归档。');
    const hash=await digest(serialized), form=new FormData();form.append('file',new Blob([serialized],{type:'text/plain'}),`${hash}.txt`);
    const uploaded=await this.ports.request<FileData>(fileRoot(root.recordId),'POST',form,`pd-${hash}`);
    const nextHead:Head={fileId:id(uploaded.fileId),hash,version:next.version};
    const verified=await this.readFile(root.recordId,nextHead);check(JSON.stringify(verified)===JSON.stringify(next),'上传后核对未通过，未发布业务版本。');
    await verifyInputSources(verified.sources,this.ports);
    let active=setting;
    for(let attempt=0;attempt<2;attempt++) {
      check(sameHead(active.index.heads[root.recordId],previous),'业务资料已被其他顾问更新，本次未覆盖，请刷新核对。');
      const index=clone(active.index);index.heads[root.recordId]=nextHead;
      check(bytes(JSON.stringify(index))<=limits.indexBytes,'App 索引达到容量上限，本次未发布，已有版本保留。');
      try { await this.ports.setSetting(settingKey,index,active.revision); return next; }
      catch(error) {
        if(!(error && typeof error==='object' && 'status' in error && Number(error.status)===412)) throw error;
        const latest=await this.index();
        // 同操作的另一个请求可能已经完成，按已发布内容返回，不重复推进业务。
        if(!sameHead(latest.index.heads[root.recordId],previous)) {
          const currentRef=latest.index.heads[root.recordId], current=currentRef ? await this.readFile(root.recordId,currentRef) : null;
          const done=current?.operations.find(o=>o.id===operationId);
          check(done?.requestHash===requestHash && done.memberId===memberId,'业务资料已被其他顾问更新，本次未覆盖，请刷新核对。');return current!;
        }
        check(attempt===0,'团队正在同时保存，请稍后用相同操作重试；本次未发布。');active=latest;
      }
    }
    throw new Error('版本未发布。');
  }
  async inspectSources(opportunityId:unknown,sources:Source[]):Promise<DeliveryCase> {
    const root=await this.root(opportunityId),state=await this.load(root.recordId)??createCase(root.recordId,root.displayLabel,id(this.ports.memberId()),this.initialSources);
    const next=transition(state,{type:'sources',sources},{memberId:this.ports.memberId(),now:this.ports.now()});
    check(bytes(JSON.stringify(next))+3000<=limits.snapshotBytes,'业务材料容量不足，客户笔记尚未创建。请先处理资料容量。');return state;
  }
  async appendSources(opportunityId:unknown,sources:Source[],selectedStandardId?:string):Promise<DeliveryCase> {
    const state=await this.load(opportunityId),added=sources.filter(s=>!state?.sources.some(old=>old.id===s.id));
    if(!added.length){check(state,'没有可使用的业务资料。');if(selectedStandardId&&activePresalesStandard(state).id!==selectedStandardId)return this.save({opportunityId,basis:state.version,operationId:`standard-${state.version}-${(await digest(selectedStandardId)).slice(0,32)}`,command:{type:'standard',sourceId:selectedStandardId}});return state;}
    return this.save({opportunityId,basis:state?.version??0,operationId:`sources-${(await digest(JSON.stringify([added.map(s=>s.id),selectedStandardId??null]))).slice(0,40)}`,command:{type:'sources',sources:added,...(selectedStandardId?{selectedStandardId}:{})}});
  }
}
