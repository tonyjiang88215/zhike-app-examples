import type {Source,SourceKind} from '../domain/types.js';
import {parseInputReference,type InputReference} from '../domain/input-evidence.js';
import {check,object,text} from '../domain/validation.js';
import {sourceDigest} from './record-sources.js';
import {verifyPreparedSources} from './prepared-materials.js';
interface Ports {request<T>(path:string,method?:string,body?:unknown):Promise<T>}
interface Resolved {fileName:string;quote:string;location:Record<string,unknown>;revisionId:string;verification:'source_verified';sourceContext?:{messageText:string;segmentText:string;messageTruncated:boolean;segmentTruncated:boolean;sha256:string}}
export async function inspectedInput(inputReference:InputReference,resolved:Resolved){
 check(!!resolved.sourceContext,'当前环境尚未接通文档上下文读取，请联系管理员；已有保存稿保持不变。');
 const c=object(resolved.sourceContext,['messageText','segmentText','messageTruncated','segmentTruncated','sha256']);
 check(typeof c.messageText==='string'&&c.messageText.length<=4000&&typeof c.segmentText==='string'&&c.segmentText.length<=8000&&c.segmentText.includes(resolved.quote),'文档上下文尚不可用，请确认运行环境已接通来源读取。');
 check(typeof c.messageTruncated==='boolean'&&typeof c.segmentTruncated==='boolean'&&typeof c.sha256==='string'&&/^[a-f0-9]{64}$/.test(c.sha256),'文档上下文格式不正确。');
 const sourceContext={messageText:c.messageText,segmentText:c.segmentText,messageTruncated:c.messageTruncated,segmentTruncated:c.segmentTruncated};
 const contextHash=await sourceDigest('input-context',JSON.stringify([inputReference,resolved.fileName,c.sha256,sourceContext]));
 return {sourceContext,contextHash,title:resolved.fileName.slice(0,150)};
}
export async function resolveInput(value:unknown,ports:Ports):Promise<{inputReference:InputReference;resolved:Resolved}> {
 const v=object(value,['conversationId','messageId','reference','revisionId']);
 // 未保存前还不知道解析版本，其余定位使用同一严格校验。
 const inputReference=parseInputReference({...v,revisionId:v.revisionId??'pending'});
 const resolved=await ports.request<Resolved>('/input-evidence/resolve','POST',{...inputReference,...(v.revisionId===undefined?{revisionId:undefined}:{})});
 check(resolved.verification==='source_verified'&&resolved.quote===inputReference.reference.quote,'文档原句未通过平台核验。');
 text(resolved.fileName,'原件名称',1000);text(resolved.revisionId,'解析版本',100);object(resolved.location);
 check(v.revisionId===undefined||resolved.revisionId===v.revisionId,'文档解析版本已变化，请重新读取。');
 return {inputReference:{...inputReference,revisionId:resolved.revisionId},resolved};
}
export async function inputSource(kind:SourceKind,inputReference:InputReference,resolved:Resolved,bindContext=true):Promise<Source> {
 check(kind!=='simulated','上传原件不能标成模拟内置来源。');
 const title=`文档：${resolved.fileName.slice(0,110)} · 片段${inputReference.reference.segmentOrdinal}`;
 // 新来源把上传说明绑定进已有版本摘要；旧来源按原身份回查，不伪造历史归属确认。
 const context=bindContext?(await inspectedInput(inputReference,resolved)).contextHash:undefined;
 const hash=await sourceDigest(JSON.stringify(context?[kind,title,inputReference,context]:[kind,title,inputReference]),resolved.quote);
 return {id:`${bindContext?'input-context-':'input-'}${hash.slice(0,40)}`,kind,title,text:resolved.quote,inputReference};
}
/** 不缓存跨请求授权，也不以已存文字绕过撤权或解析版本变化。 */
export async function verifyInputSources(sources:readonly Source[],ports:Ports):Promise<void> {
 await verifyPreparedSources(sources,ports);
 for(const source of sources.filter(s=>s.inputReference)){
  const ref=parseInputReference(source.inputReference),{resolved}=await resolveInput(ref,ports);
  const actual=await inputSource(source.kind,ref,resolved,source.id.startsWith('input-context-'));
  check(!source.recordSource&&!source.url&&actual.id===source.id&&actual.title===source.title&&actual.text===source.text,'文档来源快照或身份不一致，请重新读取原件。');
 }
}
