import type {Source} from './types.js';
import {check,id,object,oneOf,text} from './validation.js';
export function parseRecordSource(value:unknown):NonNullable<Source['recordSource']> {
  const v=object(value,['kind','recordId','sha256','updatedAt']);check(typeof v.sha256==='string'&&/^[a-f0-9]{64}$/.test(v.sha256),'原文摘要格式错误。');
  const updatedAt=text(v.updatedAt,'来源更新时间',100);check(!Number.isNaN(Date.parse(updatedAt)),'来源时间格式错误。');
  return {kind:oneOf(v.kind,['notes','activities']),recordId:id(v.recordId),sha256:v.sha256,updatedAt};
}
/** 历史来源留给已保存稿回查；新证据只使用每条CRM原文最后导入的版本。 */
export function currentSources(sources:readonly Source[]):Source[] {
  const latest=new Map<string,string>();for(const s of sources)if(s.recordSource)latest.set(`${s.recordSource.kind}:${s.recordSource.recordId}`,s.id);
  const materials=new Map<string,string>();for(const s of sources)if(s.materialReference)materials.set(s.materialReference.attachmentId,s.materialReference.preparationId);
  return sources.filter(s=>(!s.recordSource||latest.get(`${s.recordSource.kind}:${s.recordSource.recordId}`)===s.id)&&(!s.materialReference||materials.get(s.materialReference.attachmentId)===s.materialReference.preparationId));
}
