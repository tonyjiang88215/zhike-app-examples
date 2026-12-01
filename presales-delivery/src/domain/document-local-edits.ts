import {check,list,object} from './validation.js';
import {DocumentEvidenceError} from './document-edit-evidence.js';

/** UTF-16位置只供服务端定位；模型和客户端不能指定原文范围。 */
export interface DocumentEditRange {from:number;to:number}
export interface AppliedDocumentEdit extends DocumentEditRange {before:string;after:string}
/** 所有定位均基于冻结原文，复核只允许纠正已触及范围；不认证替换片段的业务含义。 */
export function applyDocumentEdits(original:string,value:unknown,allowed?:DocumentEditRange[]):{content:string;edits:AppliedDocumentEdit[];ranges:DocumentEditRange[]} {
 const edits=list(value,24).map((raw,index)=>{
  const row=object(raw,['before','after']);
  check(typeof row.before==='string'&&row.before.length>0&&row.before.length<=8192,'请提供目标内连续且唯一的准确原文。');
  check(typeof row.after==='string'&&row.after.length<=8192,'替换文字超长或格式不正确。');
  const from=original.indexOf(row.before);
  if(from<0||original.indexOf(row.before,from+1)>=0)throw new DocumentEvidenceError(`edits.${index}.before`,'edit_target_ambiguous','修改原文不能在本轮目标内唯一定位；请使用冻结目标中的连续原文，不能使用上次候选或范围外内容。');
  const to=from+row.before.length;
  if(allowed&&!allowed.some(r=>from>=r.from&&to<=r.to))throw new DocumentEvidenceError(`edits.${index}.before`,'edit_scope_expanded','复核只能纠正或撤回本轮已经修改的片段；其余原文保持不变。');
  return {from,to,before:row.before,after:row.after};
 }).filter(edit=>edit.before!==edit.after).sort((a,b)=>a.from-b.from);
 for(let i=1;i<edits.length;i++)if(edits[i]!.from<edits[i-1]!.to)throw new DocumentEvidenceError('edits','edit_overlap','修改片段重叠，请合并为不重叠的原文修改。');
 let result='',offset=0;
 for(const edit of edits){result+=original.slice(offset,edit.from)+edit.after;offset=edit.to;}
 result+=original.slice(offset);
 return {content:result,edits,ranges:edits.map(({from,to})=>({from,to}))};
}
