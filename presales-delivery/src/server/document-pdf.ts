import {pdfDocument} from '../domain/pdf-document.js';
import {bytes,check,clone,id,integer,object,oneOf,text} from '../domain/validation.js';
import type {Artifact,DeliveryCase} from '../domain/types.js';
import {digest,type DeliveryStore} from './store.js';

export interface PdfJob {
 jobId:string;status:'queued'|'running'|'succeeded'|'failed'|'cancelled';
 output:{documentRef:string;fileName:string;pageCount:number;sizeBytes:number;expiresAt:string}|null;
 error:{code:string}|null;
}
export interface PdfView {artifactId:string;materialVersion:number;createdAt:string;job:PdfJob;expired:boolean;pdfHash?:string}
/** 成员级文件引用；摘要用于同稿核对，不保存客户正文或覆盖原材料版本。 */
interface PdfRecord {opportunityId:string;artifactId:string;memberId:string;contentHash:string;requestHash:string;operationId:string;createdAt:string;jobId?:string;sourceHash?:string;pdfHash?:string}
interface PdfIndex {schemaVersion:1;items:Record<string,PdfRecord>}
interface PdfPorts {
 memberId():string;now():string;
 request<T>(path:string,method?:string,body?:unknown,key?:string):Promise<T>;
 getSetting(key:string):Promise<{value:unknown;revision:number}>;
 setSetting(key:string,value:PdfIndex,revision:number):Promise<unknown>;
}
const settingKey='delivery-pdfs-v1';
function readIndex(value:unknown):PdfIndex {
 if(value===null)return {schemaVersion:1,items:{}};
 const v=object(value,['schemaVersion','items']);check(v.schemaVersion===1&&bytes(JSON.stringify(value))<=48*1024,'PDF 版本索引不兼容或超限。');
 const items=object(v.items);check(Object.keys(items).length<=100,'PDF 版本索引已达上限。');
 for(const raw of Object.values(items)){
  const row=object(raw,['opportunityId','artifactId','memberId','contentHash','requestHash','operationId','createdAt','jobId','sourceHash','pdfHash']);
  for(const key of ['opportunityId','artifactId','memberId','operationId'])id(row[key]);
  for(const key of ['contentHash','requestHash','sourceHash','pdfHash'])if(row[key]!==undefined)check(typeof row[key]==='string'&&/^[a-f0-9]{64}$/.test(row[key] as string),'PDF 版本校验信息损坏。');
  check(typeof row.contentHash==='string'&&typeof row.requestHash==='string'&&typeof row.createdAt==='string'&&Number.isFinite(Date.parse(row.createdAt)),'PDF 版本记录不完整。');
  if(row.jobId!==undefined)id(row.jobId);
 }
 return v as unknown as PdfIndex;
}
function readJob(value:unknown):PdfJob {
 const v=object(value),status=oneOf(v.status,['queued','running','succeeded','failed','cancelled']);
 const output=v.output==null?null:object(v.output,['documentRef','fileName','pageCount','sizeBytes','expiresAt']);
 const parsed=output?{documentRef:id(output.documentRef),fileName:text(output.fileName,'文件名称',120),pageCount:integer(output.pageCount,'PDF页数',1,50),sizeBytes:integer(output.sizeBytes,'PDF大小',1,8*1024*1024),expiresAt:text(output.expiresAt,'文件有效期',80)}:null;
 check(status!=='succeeded'||parsed!==null,'PDF 未返回实际交付文件。');
 check(!parsed||Number.isFinite(Date.parse(parsed.expiresAt)),'PDF 文件有效期不合法。');
 return {jobId:id(v.jobId),status,output:parsed,error:v.error==null?null:{code:text(object(v.error).code,'生成失败原因',100)}};
}
/** 只保存版本引用；每次操作重新读取获权根记录，不改变业务快照或文书。 */
export class DocumentPdfs {
 constructor(private readonly store:Pick<DeliveryStore,'load'>,private readonly ports:PdfPorts){}
 private async target(value:unknown){
  const v=object(value,['opportunityId','artifactId','operationId']),state=await this.store.load(v.opportunityId);check(state,'业务不可读。');
  const doc=state.artifacts.find(d=>d.id===id(v.artifactId));check(doc,'请先保存当前材料版本，再生成 PDF。');
  const memberId=id(this.ports.memberId()),contentHash=await digest(JSON.stringify({title:doc.title,content:doc.content,sourceIds:doc.sourceIds}));
  const request=this.request(state,doc),requestHash=await digest(JSON.stringify(request));
  // 同一原稿换排版后生成独立文件，旧文件与旧索引保留；不得把旧源码视为当前排版。
  return {state,doc,memberId,contentHash,request,requestHash,slot:`${state.opportunityId}:${doc.id}:${memberId}:${requestHash}`,operationId:v.operationId};
 }
 private async index(){const setting=await this.ports.getSetting(settingKey);return {value:readIndex(setting.value),revision:integer(setting.revision,'配置版本')};}
 private async put(slot:string,row:PdfRecord,expected:string|null):Promise<PdfRecord>{
  for(let attempt=0;attempt<3;attempt++){
   const current=await this.index(),old=current.value.items[slot];
   if((old?.operationId??null)!==expected){check(old,'PDF 请求已变化，请刷新。');return old;}
   const next=clone(current.value);next.items[slot]=row;check(Object.keys(next.items).length<=100&&bytes(JSON.stringify(next))<=48*1024,'PDF 版本索引已达上限，已有文件保留。');
   try{await this.ports.setSetting(settingKey,next,current.revision);return row;}
   catch(error){if(!(error&&typeof error==='object'&&'status'in error&&error.status===412))throw error;}
  }
  throw new Error('团队正在同时生成，请用原操作重试。');
 }
 private request(state:DeliveryCase,doc:Artifact){
  const compiled=pdfDocument(state,doc),fileName=doc.title.replace(/[\\/:\u0000-\u001f\u007f]/g,' ').slice(0,100)+'.pdf';
  return {source:{kind:'files',files:compiled.files,design:{preset:'business-blue'},expectedTexts:compiled.expectedTexts},data:{},locale:'zh-CN',timeZone:'Asia/Shanghai',fileName};
 }
 private async progress(target:Awaited<ReturnType<DocumentPdfs['target']>>,record:PdfRecord):Promise<PdfView>{
  const {state,doc,memberId,contentHash,slot,request,requestHash}=target;
  check(record.opportunityId===state.opportunityId&&record.artifactId===doc.id&&record.memberId===memberId&&record.contentHash===contentHash&&record.requestHash===requestHash,'PDF 与当前保存的原稿版本不一致。');
  let row=record,job:PdfJob;
  if(!row.jobId){
   check(await digest(JSON.stringify(request))===row.requestHash,'排版配置已变化，请重新生成，不复用旧请求。');
   job=readJob(await this.ports.request('/document-renders','POST',request,`pd-pdf-${await digest(JSON.stringify({slot,operationId:row.operationId,hash:row.requestHash}))}`));
   row=await this.put(slot,{...row,jobId:job.jobId},row.operationId);
   check(row.jobId===job.jobId,'PDF 请求已有更新，请刷新。');
  }else job=readJob(await this.ports.request(`/document-jobs/${id(row.jobId)}`));
  check(job.jobId===row.jobId&&(!job.output||job.output.documentRef===job.jobId),'PDF 文件与生成任务不一致。');
  const expired=!!job.output&&Date.parse(job.output.expiresAt)<=Date.parse(this.ports.now());
  if(job.status==='succeeded'&&!expired&&!row.pdfHash){
   const source=object(await this.ports.request(`/document-jobs/${job.jobId}/source`)),files=object(source.files);
   check(source.documentRef===job.jobId&&Object.keys(files).every(key=>['index.html','print.css','__document_design.json'].includes(key))&&files['index.html']===request.source.files['index.html']&&files['print.css']===request.source.files['print.css'],'生成源码与已保存原稿不一致，本文件不作为当前成果。');
   check(typeof source.sourceHash==='string'&&/^[a-f0-9]{64}$/.test(source.sourceHash)&&typeof source.pdfHash==='string'&&/^[a-f0-9]{64}$/.test(source.pdfHash),'PDF 成品校验信息缺失。');
   row=await this.put(slot,{...row,sourceHash:source.sourceHash,pdfHash:source.pdfHash},row.operationId);
  }
  return {artifactId:doc.id,materialVersion:pdfDocument(state,doc).version,createdAt:row.createdAt,job,expired,...(row.pdfHash?{pdfHash:row.pdfHash}:{})};
 }
 async status(value:unknown):Promise<PdfView|null>{const target=await this.target(value),row=(await this.index()).value.items[target.slot];return row?this.progress(target,row):null;}
 async create(value:unknown):Promise<PdfView>{
  const target=await this.target(value),operationId=id(target.operationId),index=await this.index(),old=index.value.items[target.slot];
  if(old){const current=await this.progress(target,old);if(!['failed','cancelled'].includes(current.job.status)&&!current.expired)return current;}
  const row=await this.put(target.slot,{opportunityId:target.state.opportunityId,artifactId:target.doc.id,memberId:target.memberId,contentHash:target.contentHash,requestHash:target.requestHash,operationId,createdAt:this.ports.now()},old?.operationId??null);
  return this.progress(target,row);
 }
}
