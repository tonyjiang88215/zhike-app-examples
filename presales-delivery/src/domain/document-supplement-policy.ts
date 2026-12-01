import type {DocumentAIRequest} from '@77-zhike/app-sdk/ui';
import {DocumentEvidenceError} from './document-edit-evidence.js';

/** 只兜住实测已出现的工作扩张；不把有限词法检测当作完整语义认证。 */
const risks=[
 /(?:提供|准备|整理|汇总|收集|提交|补充|填写)[^，。；;\n]{0,40}(?:清单|样例|示例|资料|材料|回执|记录|字段|名单|场景)/gu,
 /(?:指定|委派|选派|安排|确定)[^，。；;\n]{0,16}(?:负责人|接口人|专人|代表|人员)/gu,
 /(?:熟悉业务的?人员|既有业务人员|关键用户|客户代表|专人|一名负责人)[^，。；;\n]{0,8}(?:参与|负责|承担|跟进)[^，。；;\n]{0,20}/gu,
 /(?:系统验证|额外检查|独立操作验证|新增验证)/gu,
];
const clean=(value:string)=>value.replace(/[*_`]/gu,'').replace(/\s+/gu,'');
function positiveOccurrences(value:string,phrase:string):boolean {
 let start=value.indexOf(phrase);
 while(start>=0){
  const prefix=value.slice(Math.max(0,start-16),start).split(/[，。；;\n]/u).at(-1)??'';
  if(!/(?:不|勿|别|避免|禁止|无需|无须|未要求|未确认)[^，。；;\n]{0,12}$/u.test(prefix))return true;
  start=value.indexOf(phrase,start+phrase.length);
 }
 return false;
}
/** 原文只证明该动作已经写过；新增动作仍须客户资料或真人明确点名，泛泛“给建议”不授权。 */
export function assertSupplementWork(request:DocumentAIRequest,proposal:string,customerSources:string[]):void {
 if(request.operation!=='insertBelow')return;
 const candidate=clean(proposal),basis=[request.context,request.instruction,...customerSources].map(clean),unsupported=new Set<string>();
 for(const pattern of risks)for(const match of candidate.matchAll(new RegExp(pattern))){
  const action=match[0];
  if(positiveOccurrences(candidate,action)&&!basis.some(value=>positiveOccurrences(value,action)))unsupported.add(action);
 }
 if(unsupported.size)throw new DocumentEvidenceError('content','unsupported_customer_action',`补写新增“${[...unsupported].slice(0,3).join('”“')}”，未找到原文已有安排、客户依据或真人点名要求。请删除整个新增动作，改为解释已有角色与工作的协作关系；仅添加或删除“建议、可选”不能通过。`);
}
