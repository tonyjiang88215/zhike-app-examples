import type {DocumentAIRequest} from '@77-zhike/app-sdk/ui';
import {DocumentEvidenceError} from './document-edit-evidence.js';

/** 只处理可由冻结原文唯一证明的包络，不猜测位置、不把局部授权扩大成全文。 */
export function normalizeDocumentOutput(request:Pick<DocumentAIRequest,'scope'|'operation'|'content'|'context'>,value:string):string {
 if(request.operation==='review'||request.scope==='document')return value;
 if(request.operation==='insertBelow'){
  if(request.content&&value.startsWith(request.content)){
   const addition=value.slice(request.content.length).replace(/^\n{1,2}/,'');
   if(!addition.trim())throw new DocumentEvidenceError('content','empty_insertion','本轮没有新增文字，只返回新增片段，不重复原章节。');
   return addition;
  }
  return value;
 }
 const index=request.context.indexOf(request.content);
 if(!request.content||index<0||request.context.indexOf(request.content,index+request.content.length)>=0)return value;
 const prefix=request.context.slice(0,index),suffix=request.context.slice(index+request.content.length);
 if(!prefix&&!suffix)return value;
 const samePrefix=value.startsWith(prefix),sameSuffix=value.endsWith(suffix);
 if(samePrefix&&sameSuffix&&value.length>=prefix.length+suffix.length)return value.slice(prefix.length,value.length-suffix.length);
 if(prefix&&samePrefix||suffix&&sameSuffix)throw new DocumentEvidenceError('content','scope_mismatch','返回内容包含本轮范围外的稿件且外部文字有变化；请只返回本轮选段或块的新文字。');
 return value;
}
