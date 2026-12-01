import type {Source} from './types.js';
import {check,id,integer,list,object,oneOf} from './validation.js';

/** 已完成整理的来源定位；不授予文件读取或跨商机复用权限。 */
export interface MaterialReference {
 preparationId:string;attachmentId:string;revisionId:string;sha256:string;
 role:'company'|'customer'|'standard'|'internal';ordinals:number[];
}
export interface PreparedMaterial {
 source?:{kind:'record_file';objectSlug:string;recordId:string}|null;
 /** 当前成员跳过未就绪部分；已确认用途的片段仍可用，原任务和原件保持。 */
 excluded?:boolean;
 preparationId:string;attachmentId:string;fileName:string;sha256:string;revisionId:string;
 status:'queued'|'running'|'ready'|'needs_clarification'|'failed';description:string;purposeHint:string;
 summary:string|null;question:string|null;
 analysis:{role:string;summary:string;blocks:{ordinal:number;role:string;meaning:string;summary:string}[];question:string|null}|null;
 segments:{ordinal:number;location:Record<string,unknown>;text:string}[]|null;
}
export function parseMaterialReference(value:unknown):MaterialReference {
 const v=object(value,['preparationId','attachmentId','revisionId','sha256','role','ordinals']);
 check(typeof v.sha256==='string'&&/^[a-f0-9]{64}$/.test(v.sha256),'资料摘要不合法。');
 const ordinals=list(v.ordinals,256).map(value=>integer(value,'原文段落位置',1,500));
 check(ordinals.length>0&&new Set(ordinals).size===ordinals.length,'资料片段不完整。');
 return {preparationId:id(v.preparationId),attachmentId:id(v.attachmentId),revisionId:id(v.revisionId),sha256:v.sha256,
  role:oneOf(v.role,['company','customer','standard','internal']),ordinals};
}
export const materialKind=(role:MaterialReference['role']):Source['kind']=>role==='company'?'official':role==='standard'?'method':role==='internal'?'internal':'customer';
