import type {DeliveryCase,DocumentKind} from './types.js';
import {relatedMaterials,reviewTopics} from './preflight.js';
import {UserError,list,text} from './validation.js';
import {currentSources} from './record-sources.js';

export interface DocumentEvidence {
 evidenceId:string;label:string;text:string;role:'customer'|'official'|'method'|'material';
 /** 来源与旧文书分属不同证据空间，material 只能用于一致性。 */
 sourceId?:string;kind?:DocumentKind;
}
export class DocumentEvidenceError extends UserError {
 constructor(public field:string,public code:string,message:string){super(message);}
}
/** 保留全部空白和 Unicode；编号绑定业务版本与片段原始偏移，不让模型重抄引文。 */
export function evidenceCatalog(state:Pick<DeliveryCase,'version'|'sources'|'artifacts'>):DocumentEvidence[] {
 const result:DocumentEvidence[]=[];
 const add=(body:string,prefix:string,meta:Omit<DocumentEvidence,'evidenceId'|'text'>)=>{
  let start=0;
  while(start<body.length){
   let end=Math.min(start+1000,body.length);
   if(end<body.length&&/[\uD800-\uDBFF]/.test(body[end-1]!))end--;
   if(end<body.length){const paragraph=body.lastIndexOf('\n\n',end-2);if(paragraph>start+300)end=paragraph+2;}
   result.push({...meta,evidenceId:`${prefix}_${start}`,text:body.slice(start,end)});start=end;
  }
 };
 currentSources(state.sources).forEach((source,index)=>add(source.text,`E${state.version}_${index}`,{sourceId:source.id,label:source.title,role:['customer','simulated'].includes(source.kind)?'customer':source.kind as 'official'|'method'}));
 relatedMaterials(state).forEach((doc,index)=>add(doc.content,`M${state.version}_${index}`,{label:doc.title,role:'material',kind:doc.kind}));
 const rank={customer:0,material:1,official:2,method:3};
 return result.sort((a,b)=>rank[a.role]-rank[b.role]);
}
/** 按字符预算分页，结果显式续读，不截断后假装已经读全。 */
export function evidencePage(catalog:DocumentEvidence[],cursor=0) {
 if(!Number.isSafeInteger(cursor)||cursor<0||cursor>catalog.length)throw new DocumentEvidenceError('cursor','cursor_invalid','分页位置无效，请使用上次 nextCursor。');
 const references:DocumentEvidence[]=[];let chars=0,index=cursor;
 for(;index<catalog.length;index++){
  const row=catalog[index]!;if(references.length&&chars+row.text.length>5000)break;
  references.push(row);chars+=row.text.length;
 }
 return {references,...(index<catalog.length?{nextCursor:index}:{}),total:catalog.length};
}
export function resolveEvidence(catalog:DocumentEvidence[],seen:string[],value:unknown,topic:typeof reviewTopics[number]|'decision',field:string) {
 const refs=list(value,8);
 if(!refs.length)throw new DocumentEvidenceError(`${field}.evidenceIds`,'evidence_required','请引用已读取的依据编号，不需要复制原文。');
 if(new Set(refs).size!==refs.length)throw new DocumentEvidenceError(`${field}.evidenceIds`,'evidence_duplicate','同一检查不重复引用相同片段。');
 return refs.map(raw=>{
  const evidenceId=text(raw,'依据编号',100),row=catalog.find(r=>r.evidenceId===evidenceId);
  if(!row||!seen.includes(evidenceId))throw new DocumentEvidenceError(`${field}.evidenceIds`,'evidence_unread','依据编号未在本轮读取；请用 review-document-edit 读取对应页，再选择返回的编号。');
  const allowed=topic==='consistency'||(topic==='facts'&&row.role!=='material')||row.role==='customer';
  if(!allowed)throw new DocumentEvidenceError(`${field}.evidenceIds`,'evidence_role','客户承诺、完成与待决事项只能引用客户过程来源；旧文书只能用于一致性，不能证明自身事实。');
  return {sourceId:row.sourceId??row.evidenceId,quote:row.text};
 });
}
