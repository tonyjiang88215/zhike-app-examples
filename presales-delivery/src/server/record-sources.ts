import type {Source} from '../domain/types.js';
import type {CommunicationSource} from '../domain/business-context.js';
import {currentSources,parseRecordSource} from '../domain/record-sources.js';
import {check,text} from '../domain/validation.js';
import {BusinessContextReader} from './business-context.js';

interface ReadPorts {request<T>(path:string,method?:string,body?:unknown):Promise<T>;now():string}
export async function sourceDigest(title:string,body:string):Promise<string> {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([title,body])));return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function recordSource(row:CommunicationSource):Promise<Source> {
  const title=text(row.title,'资料名称',160);text(row.content,'资料正文',12000);const sha256=await sourceDigest(title,row.content);
  const version=await sourceDigest(sha256,row.updatedAt);
  return {id:`crm-${row.kind}-${row.recordId}-${version.slice(0,16)}`,title,kind:'customer',text:row.content,recordSource:{kind:row.kind,recordId:row.recordId,sha256,updatedAt:row.updatedAt}};
}
/** 当前获权原文与保存时版本分开；老正文只用于既有稿追溯，撤权则整份App状态拒绝返回。 */
export async function verifyRecordSources(opportunityId:string,sources:readonly Source[],ports:ReadPorts,fresh=false):Promise<Source[]> {
  const rows=sources.filter(s=>s.recordSource),latest=new Map<string,Promise<Source>>(),reader=new BusinessContextReader(ports);
  for(const row of rows){
    const ref=parseRecordSource(row.recordSource),version=await sourceDigest(ref.sha256,ref.updatedAt);check(row.kind==='customer'&&await sourceDigest(row.title,row.text)===ref.sha256&&row.id===`crm-${ref.kind}-${ref.recordId}-${version.slice(0,16)}`,'原文版本摘要或身份不一致。');
    const key=`${ref.kind}:${ref.recordId}`;if(!latest.has(key))latest.set(key,reader.source({opportunityId,kind:ref.kind,recordId:ref.recordId}).then(recordSource));
    // 每个批次串行授权；不缓存跨请求的权限或原文。
    await latest.get(key);
  }
  const result=await Promise.all(latest.values());
  if(fresh)for(const row of currentSources(rows)){const ref=row.recordSource!,now=result.find(s=>s.recordSource!.kind===ref.kind&&s.recordSource!.recordId===ref.recordId);check(now?.id===row.id,'CRM原文已更新。当前校订保留，请先在资料区使用最新版后重新发起本轮工作。');}
  return result;
}
