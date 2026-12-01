import type {Artifact,Candidate,DeliveryCase,Source} from './types.js';
import {check,clone} from './validation.js';
import type {JsonValue} from '@77-zhike/app-sdk';
export interface DiffRun {kind:'same'|'removed'|'added';lines:string[]}
/** 按行精确比较；大段替换使用有界回退，任何分支都能无损重构原稿和新稿。 */
export function documentDiff(before:string,after:string):DiffRun[] {
  const a=before.split('\n'),b=after.split('\n'),runs:DiffRun[]=[];
  const push=(kind:DiffRun['kind'],lines:string[])=>{if(!lines.length)return;const last=runs.at(-1);if(last?.kind===kind)last.lines.push(...lines);else runs.push({kind,lines:[...lines]});};
  let start=0,endA=a.length,endB=b.length;
  while(start<endA&&start<endB&&a[start]===b[start])start++;
  while(endA>start&&endB>start&&a[endA-1]===b[endB-1]){endA--;endB--;}
  push('same',a.slice(0,start));
  const n=endA-start,m=endB-start;
  if((n+1)*(m+1)>250000){push('removed',a.slice(start,endA));push('added',b.slice(start,endB));}
  else {
    const table=Array.from({length:n+1},()=>new Uint16Array(m+1));
    for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)table[i]![j]=a[start+i]===b[start+j]?1+table[i+1]![j+1]!:Math.max(table[i+1]![j]!,table[i]![j+1]!);
    let i=0,j=0;
    while(i<n||j<m){if(i<n&&j<m&&a[start+i]===b[start+j]){push('same',[a[start+i]!]);i++;j++;}else if(i<n&&(j===m||table[i+1]![j]!>=table[i]![j+1]!)){push('removed',[a[start+i++]!]);}else push('added',[b[start+j++]!]);}
  }
  push('same',a.slice(endA));return runs;
}
export interface ReviewReference {id:string;type:string;label:string;value:Record<string,unknown>}
interface PreparedReviewReference {id:string;type:string;label:string;value:Record<string,string|number>;revision:string;snapshot:JsonValue}
/** 只解析当前工作区真实材料，忽略调用方夹带的标签、正文或快照。待审稿始终标为未采用。 */
export function prepareReviewReference(state:Pick<DeliveryCase,'opportunityId'|'version'|'artifacts'>,candidate:Candidate|null,ref:ReviewReference):PreparedReviewReference {
  check(ref.value.opportunityId===state.opportunityId,'资料引用不属于当前业务。');
  if(ref.type==='material') {
    const doc=state.artifacts.find(d=>d.id===ref.value.artifactId);check(doc,'被引用材料已不可读，请重新选择。');
    return {id:ref.id,type:ref.type,label:doc.title,value:{opportunityId:state.opportunityId,artifactId:doc.id},revision:String(state.version),snapshot:{title:doc.title,content:doc.content,kind:doc.kind,basis:doc.basis}};
  }
  check(ref.type==='draft'&&candidate&&candidate.opportunityId===state.opportunityId&&candidate.basis===state.version&&ref.value.basis===state.version,'待审稿已变化，请从当前成果重新发起修改。');
  const doc=candidate.documents.find(d=>d.kind===ref.value.kind);check(doc,'待审稿已不可读，请重新选择。');
  const snapshot={status:'顾问正在审阅的未采用工作稿，不是客户事实或正式保存版本',document:clone(doc),documents:clone(candidate.documents),questions:[...candidate.questions],...(candidate.changes?{changes:clone(candidate.changes)}:{})};
  return {id:ref.id,type:ref.type,label:doc.title,value:{opportunityId:state.opportunityId,basis:state.version,kind:doc.kind},revision:String(state.version),snapshot:JSON.parse(JSON.stringify(snapshot)) as JsonValue};
}
/** 仅定位可确定的内部标识泄漏，不把引用存在误当成语义事实检查。 */
export function internalReferences(content:string,sources:Pick<Source,'id'|'title'>[],artifacts:Pick<Artifact,'id'|'title'>[]) {
  return [...sources,...artifacts].filter(row=>row.id.length>=4&&content.includes(row.id));
}

interface ReviewSection {key:string;label:string;content:string;body:string;index:number}
function reviewSections(content:string):ReviewSection[] {
  const lines=content.split('\n'),starts=[0];
  for(let i=1;i<lines.length;i++)if(/^##\s+/.test(lines[i]!))starts.push(i);
  const seen=new Map<string,number>();
  return starts.map((start,index)=>{
    const section=lines.slice(start,starts[index+1]??lines.length),heading=/^##\s+(.+)/.exec(section[0]??''),label=heading?.[1]??'文书说明';
    const base=heading?(heading[1]!.match(/^\d+[.、．]?/)?.[0].replace(/[.、．]/g,'')??heading[1]!):'introduction';
    const occurrence=seen.get(base)??0;seen.set(base,occurrence+1);
    return {key:`${base}:${occurrence}`,label,content:section.join('\n'),body:(heading?section.slice(1):section).join('\n'),index};
  });
}
/** 以业务章节承载审稿，整表和段落留在上下文内，不把一处业务变化碎成多段行级控件。 */
export function documentSectionDiff(before:string,after:string) {
  const old=reviewSections(before),next=reviewSections(after),oldMap=new Map(old.map(s=>[s.key,s]));
  const rows=next.map(section=>({key:section.key,label:section.label,before:oldMap.get(section.key)??null,after:section as ReviewSection|null}));
  for(const section of old)if(!next.some(s=>s.key===section.key))rows.push({key:section.key,label:section.label,before:section,after:null});
  return {rows,changed:rows.filter(row=>!row.before||!row.after||documentDiff(row.before.content,row.after.content).some(run=>run.kind!=='same')),unchanged:rows.filter(row=>row.before&&row.after&&row.before.content===row.after.content)};
}
