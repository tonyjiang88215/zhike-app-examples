import type {Candidate,DocumentKind,Draft} from './types.js';
import {check,clone,list,object,oneOf,text} from './validation.js';
import {assertBoundTextPreserved,parseSourceBindings,retainSourceBindings} from './source-bindings.js';
import {documentLabels} from './business-pack.js';

const kinds=Object.keys(documentLabels) as DocumentKind[];
export interface RevisionUnit {id:string;text:string;writable:boolean}
export interface RevisionSession {
  baseline:Candidate;mode:'patch'|'rewrite';rewriteKinds:DocumentKind[];
  documents:{kind:DocumentKind;units:RevisionUnit[];titleWritable?:boolean}[];
}
export interface RevisionResult {candidate:Candidate;documents:RevisionSession['documents']}
/** 只识别真人发出的明确命令；模糊请求保持局部，引用与疑问不产生全文许可。 */
export function explicitRewrite(value:string):boolean {
  const first=value.trim().split('\n')[0]??'';
  if(/[?？“”「」『』"`]/.test(first)||/^(客户|资料|原文|例如)/.test(first))return false;
  if(/(?:不要|不必|不需要|无需|别|禁止|不能)[^。；;]{0,20}(?:全文|整篇|整体|整份)/.test(first))return false;
  return /^(?:请(?:帮我)?|帮我|把|将|全文|整篇|整体|整份)/.test(first)&&/(?:全文|整篇|整体|整份)(?:重新)?(?:修改|改写|重写|重构|调整)/.test(first);
}
/** 分隔符属于单元；长段有界拆分，不丢空格、换行或尾部字符。 */
function units(content:string):RevisionUnit[] {
  const parts=content.match(/[\s\S]+?(?:\n[ \t]*\n|$)/g)??[];
  return parts.flatMap(part=>{const rows:string[]=[];let rest=part;while(rest.length>1200){const line=rest.lastIndexOf('\n',1200),end=line>0?line+1:1200;rows.push(rest.slice(0,end));rest=rest.slice(end);}if(rest)rows.push(rest);return rows;}).map((value,index)=>({id:`u${index+1}`,text:value,writable:true}));
}
export function revisionSession(baseline:Candidate,mode:'patch'|'rewrite',targets:DocumentKind[],excerpt?:string):RevisionSession {
  check(targets.every(kind=>baseline.documents.some(d=>d.kind===kind)),'被引用材料已变化，请重新选择。');
  const documents=baseline.documents.map(doc=>{let offset=0;return {kind:doc.kind,titleWritable:!excerpt,units:units(doc.content).map(unit=>{const start=offset;offset+=unit.text.length;return {...unit,writable:!doc.sourceBindings?.some(b=>b.start<offset&&b.end>start)&&!(doc.sourceBindings!==undefined&&/^#{1,4} [^\n]+\s*$/.test(unit.text))};})};});
  if(excerpt) {
    check(mode==='patch'&&targets.length===1,'片段修改不能同时全文改写。');
    const doc=baseline.documents.find(d=>d.kind===targets[0])!,start=doc.content.indexOf(excerpt);
    check(start>=0&&doc.content.indexOf(excerpt,start+1)<0,'片段无法唯一定位，请从当前全文重新选择材料。');
    for(const row of documents){let offset=0;for(const unit of row.units){unit.writable=unit.writable&&row.kind===doc.kind&&offset<start+excerpt.length&&offset+unit.text.length>start;offset+=unit.text.length;}}
  }
  return {baseline:clone(baseline),mode,rewriteKinds:mode==='rewrite'?[...targets]:[],documents};
}
export function assertInitialRevision(baseline:Candidate,candidate:Candidate):void {
  for(const doc of candidate.documents){const old=baseline.documents.find(d=>d.kind===doc.kind);check(!old||JSON.stringify(old)===JSON.stringify(doc),'已有材料不能用初稿入口覆盖。请读取修改会话，使用 edit-delivery 提交局部修改；只有用户明确要求的文书支持全文改写。');}
}
export function editRevision(session:RevisionSession,value:unknown):RevisionResult {
  const v=object(value,['edits','rewrites','newDocuments','titles','citations']),candidate=clone(session.baseline),documents=clone(session.documents),seen=new Set<string>();
  for(const raw of list(v.rewrites,8)) {
    const doc=object(raw,['kind','title','content','sourceIds','sourceBindings']),kind=oneOf(doc.kind,kinds);
    check(session.rewriteKinds.includes(kind),'本轮未获得这份文书的全文改写许可，请使用局部操作。');check(!seen.has(kind),'文书重复修改。');seen.add(kind);
    const old=candidate.documents.find(d=>d.kind===kind)!;
    old.title=text(doc.title,'材料名称',160);old.content=text(doc.content,'全文',18000);old.sourceIds=list(doc.sourceIds,20).map(v=>text(v,'来源',100));
    if(doc.sourceBindings!==undefined)old.sourceBindings=parseSourceBindings(doc.sourceBindings);else delete old.sourceBindings;
    documents.find(d=>d.kind===kind)!.units=[{id:'full',text:old.content,writable:true}];
  }
  for(const raw of list(v.edits,24)) {
    const edit=object(raw,['kind','unitId','before','after']),kind=oneOf(edit.kind,kinds),row=documents.find(d=>d.kind===kind),unit=row?.units.find(u=>u.id===edit.unitId),key=`${kind}:${String(edit.unitId)}`;
    check(unit?.writable,'修改单元不在本轮允许范围，请按当前修改会话重试。');check(!seen.has(kind)&&!seen.has(key),'同一单元不能重复或与全文改写混用。');seen.add(key);
    check(typeof edit.before==='string'&&edit.before.length>0&&edit.before.length<=1200,'请提供单元内需要修改的准确原文。');
    const start=unit.text.indexOf(edit.before);check(start>=0&&unit.text.indexOf(edit.before,start+1)<0,'修改原文无法在指定单元内唯一定位，请复制该单元中的连续原文。');check(typeof edit.after==='string'&&edit.after.length<=8192,'修改内容超限。');
    unit.text=unit.text.slice(0,start)+edit.after+unit.text.slice(start+edit.before.length);
  }
  for(const row of documents){const doc=candidate.documents.find(d=>d.kind===row.kind)!,content=row.units.map(u=>u.text).join('');if(!session.rewriteKinds.includes(row.kind))assertBoundTextPreserved(doc,content);Object.assign(doc,retainSourceBindings(doc,content));}
  for(const raw of list(v.titles,8)) {
    const title=object(raw,['kind','title']),kind=oneOf(title.kind,kinds),doc=candidate.documents.find(d=>d.kind===kind);
    const row=documents.find(d=>d.kind===kind);check(doc&&(row?.titleWritable??row?.units.every(u=>u.writable)),'标题不在本轮修改范围。');check(!seen.has(`title:${kind}`),'标题重复。');seen.add(`title:${kind}`);doc.title=text(title.title,'材料名称',160);
  }
  for(const raw of list(v.citations??[],8)) {
    const row=object(raw,['kind','sourceIds']),kind=oneOf(row.kind,kinds),doc=candidate.documents.find(d=>d.kind===kind);
    check(doc&&documents.find(d=>d.kind===kind)?.units.some(u=>u.writable),'资料引用不在本轮修改范围。');check(!seen.has(`sources:${kind}`),'资料引用重复。');seen.add(`sources:${kind}`);
    const incoming=list(row.sourceIds,20).map(v=>text(v,'来源',100));
    // 局部修改保留了原正文，也必须保留其依据；模型只补新反馈时不能抹掉产品与标准。
    doc.sourceIds=session.rewriteKinds.includes(kind)?incoming:[...new Set([...doc.sourceIds,...incoming])];
    check(doc.sourceIds.length<=20,'文书关联来源超过20份，请缩小本轮修改范围。');
  }
  for(const raw of list(v.newDocuments,8)) {
    const d=object(raw,['kind','title','content','sourceIds','sourceBindings']),kind=oneOf(d.kind,kinds);check(!candidate.documents.some(doc=>doc.kind===kind),'已有材料必须通过编辑操作修改。');
    const doc:Draft={kind,title:text(d.title,'材料名称',160),content:text(d.content,'正文',18000),sourceIds:list(d.sourceIds,20).map(v=>text(v,'来源',100)),...(d.sourceBindings!==undefined?{sourceBindings:parseSourceBindings(d.sourceBindings)}:{})};candidate.documents.push(doc);documents.push({kind,units:[{id:'new',text:doc.content,writable:true}]});
  }
  return {candidate,documents};
}
/** 复核也不能越过编辑单元；按顺序更新定位，避免前一次替换使后续位置漂移。 */
export function guardRevisionCorrections(result:RevisionResult,corrections:unknown):void {
  const documents=clone(result.documents);
  for(const raw of list(corrections,24)) {
    const row=object(raw,['kind','before','after','reason']),doc=documents.find(d=>d.kind===row.kind);check(doc,'复核不在本轮修改范围。');
    const content=doc.units.map(u=>u.text).join('');check(typeof row.before==='string'&&row.before.length>0&&typeof row.after==='string','复核修改格式不正确。');
    const start=content.indexOf(row.before);check(start>=0&&content.indexOf(row.before,start+1)<0,'复核原文无法唯一定位。');let offset=0;
    const unit=doc.units.find(u=>{const end=offset+u.text.length,found=start>=offset&&start+String(row.before).length<=end;offset=end;return found;});
    check(unit?.writable,'复核修正越过本轮修改范围或跨越多个段落，请逐个允许单元修正。');const local=unit.text.indexOf(row.before);unit.text=unit.text.slice(0,local)+row.after+unit.text.slice(local+row.before.length);
  }
}
