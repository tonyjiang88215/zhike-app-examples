import {check,id,integer,object,text} from './validation.js';
export interface InputReference {
 /** 原始用户消息，仅定位；平台逐次核验当前成员及App安装。 */
 conversationId:string;messageId:string;
 reference:{kind:'attachment';attachmentId:string;sha256:string;segmentOrdinal:number;quote:string;method:'copied'};
 /** 保存时解析版本，重验时禁止悄悄换用新版本。 */
 revisionId:string;
}
export function parseInputReference(value:unknown):InputReference {
 const v=object(value,['conversationId','messageId','reference','revisionId']),r=object(v.reference,['kind','attachmentId','sha256','segmentOrdinal','quote','method']);
 check(r.kind==='attachment'&&r.method==='copied'&&typeof r.sha256==='string'&&/^[a-f0-9]{64}$/.test(r.sha256),'文档来源身份不合法。');
 const conversationId=id(v.conversationId),attachmentId=id(r.attachmentId);check(conversationId.length<=26&&attachmentId.length<=26,'文档来源标识过长。');text(r.quote,'原句',2000);
 return {conversationId,messageId:text(v.messageId,'用户消息标识',200),reference:{kind:'attachment',attachmentId,sha256:r.sha256,segmentOrdinal:integer(r.segmentOrdinal,'解析片段',1,10000),quote:r.quote as string,method:'copied'},revisionId:text(v.revisionId,'解析版本',100)};
}
