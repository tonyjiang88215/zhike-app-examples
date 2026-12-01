import type {DeliveryCase} from '../domain/types.js';
import {bytes,check,id,integer,object,text,UserError} from '../domain/validation.js';
import {BusinessContextReader} from './business-context.js';
import {recordSource,sourceDigest,verifyRecordSources} from './record-sources.js';
import {DeliveryStore} from './store.js';

export interface CaptureRequest {opportunityId:string;operationId:string;startedAt:number;title:string;text:string}
interface NoteRef {kind:'notes';recordId:string;title:string}
export type CaptureResult={status:'saved';state:DeliveryCase;note:NoteRef}|{status:'note_saved'|'unconfirmed';message:string;note?:NoteRef};
interface Journal {request:CaptureRequest;note?:NoteRef;requestHash:string;completed?:boolean}
interface Ports {
  request<T>(path:string,method?:string,body?:unknown,key?:string):Promise<T>;memberId():string;now():string;
  kv:{get(key:string):Promise<string|null>;set(key:string,value:string,options?:{ttlInSeconds:number}):Promise<unknown>;delete(key:string):Promise<unknown>};
}
function input(value:unknown):CaptureRequest {
  const v=object(value,['opportunityId','operationId','startedAt','title','text']);text(v.text,'客户原文',12000);
  return {opportunityId:id(v.opportunityId),operationId:id(v.operationId),startedAt:integer(v.startedAt,'发起时间',0,Number.MAX_SAFE_INTEGER),title:text(v.title,'资料名称',160),text:v.text as string};
}
/** 复用原App KV保留当前成员未完成输入；Note业务幂等仍由公开API负责。 */
export class CustomerSources {
  constructor(private readonly store:DeliveryStore,private readonly ports:Ports){}
  private key(opportunityId:string,operationId?:string):string {return `customer-source-v1:${id(this.ports.memberId())}:${opportunityId}:${operationId??'active'}`;}
  private async root(opportunityId:string):Promise<void> {const r=object(await this.ports.request(`/objects/opportunities/records/${opportunityId}`));check(r.objectSlug==='opportunities'&&r.recordId===opportunityId,'商机来源不一致。');}
  async pending(value:unknown):Promise<Journal|null> {
    const v=object(value,['opportunityId']),opportunityId=id(v.opportunityId);await this.root(opportunityId);
    const active=await this.ports.kv.get(this.key(opportunityId));if(!active)return null;const raw=await this.ports.kv.get(this.key(opportunityId,id(active)));if(!raw)return null;const journal=JSON.parse(raw) as Journal;if(journal.completed)return null;
    check(journal.request.opportunityId===opportunityId,'恢复资料不属于本业务。');if(journal.note)await new BusinessContextReader(this.ports).source({opportunityId,...{kind:'notes',recordId:journal.note.recordId}});
    return journal;
  }
  async capture(value:unknown):Promise<CaptureResult> {
    const request=input(value),{opportunityId,operationId,title}=request;await this.root(opportunityId);
    const now=Date.parse(this.ports.now());check(request.startedAt<=now+5*60*1000&&request.startedAt>=now-6*24*60*60*1000,'原操作已超过安全重试期限。请先在商机笔记中核对，不能自动重新创建。');
    const requestHash=await sourceDigest(title,request.text),key=this.key(opportunityId,operationId),raw=await this.ports.kv.get(key),existing=raw?JSON.parse(raw) as Journal:null,active=await this.pending({opportunityId});
    check(!!existing||!active||active.request.operationId===operationId,'有一份客户补充尚未完成，请先恢复原保存。');
    check(!existing||existing.request.operationId===operationId&&existing.requestHash===requestHash&&existing.request.startedAt===request.startedAt,'有一份客户补充尚未完成，请先恢复原保存。');
    // 已完成的App来源可直接恢复；不因响应丢失再次推进版本。
    const state=await this.store.load(opportunityId);
    if(existing?.note){const found=state?.sources.find(s=>s.recordSource?.kind==='notes'&&s.recordSource.recordId===existing.note!.recordId&&s.recordSource.sha256===requestHash);if(found){await this.ports.kv.set(key,JSON.stringify({...existing,completed:true}),{ttlInSeconds:7*24*60*60});return {status:'saved',state:state!,note:existing.note};}}
    if(!existing)await this.store.inspectSources(opportunityId,[{id:`pending-${operationId}`,kind:'customer',title,text:request.text}]);
    const journal:Journal=existing??{request,requestHash};check(bytes(JSON.stringify(journal))<=52000,'本次补充过长。');
    await this.ports.kv.set(key,JSON.stringify(journal),{ttlInSeconds:7*24*60*60});
    await this.ports.kv.set(this.key(opportunityId),operationId,{ttlInSeconds:7*24*60*60});
    let note=journal.note;
    try{
      if(!note){const created=object(await this.ports.request('/notes','POST',{title,content:request.text,relatedRecords:[{objectSlug:'opportunities',recordId:opportunityId}]},`pd-note-${await sourceDigest(this.ports.memberId(),operationId)}`));note={kind:'notes',recordId:id(object(created.id).noteId),title};journal.note=note;await this.ports.kv.set(key,JSON.stringify(journal),{ttlInSeconds:7*24*60*60});}
      const original=await new BusinessContextReader(this.ports).source({opportunityId,kind:'notes',recordId:note.recordId});
      check(original.title===title&&original.content===request.text,'笔记原文已变化，未覆盖修改。请在业务资料中使用最新版。');
      const result=await this.store.appendSources(opportunityId,[await recordSource(original)]);try{await this.ports.kv.set(key,JSON.stringify({...journal,completed:true}),{ttlInSeconds:7*24*60*60});}catch{/* 已验证的保存结果不因恢复记录清理失败降级。 */}return {status:'saved',state:result,note};
    }catch(error){return {status:note?'note_saved':'unconfirmed',...(note?{note}:{}),message:note?`商机笔记已保存，App文书来源的保存尚未确认。${error instanceof UserError?error.message:''}请重试原保存；客户笔记不会重复创建。`:error instanceof UserError?error.message:'保存结果尚未确认。请恢复原操作重试，或先核对商机笔记，不要重新提交一份。'};}
  }
  async use(value:unknown):Promise<DeliveryCase> {
    const v=object(value,['opportunityId','kind','recordId']),original=await new BusinessContextReader(this.ports).source(v);
    return this.store.appendSources(original.opportunityId,[await recordSource(original)]);
  }
  async refresh(opportunityId:unknown):Promise<DeliveryCase|null> {
    const state=await this.store.load(opportunityId);if(!state)return null;
    const latest=await verifyRecordSources(state.opportunityId,state.sources,this.ports);return latest.length?this.store.appendSources(state.opportunityId,latest):state;
  }
}
