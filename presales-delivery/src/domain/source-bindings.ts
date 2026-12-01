import type {Draft,Source,SourceBinding} from './types.js';
import {check,id,integer,list,object,text} from './validation.js';
import {currentSources} from './record-sources.js';

export interface SourceFragment {
  fragmentId:string;sourceId:string;role:'customer'|'official';title:string;text:string;
  sourceStart:number;sourceEnd:number;sha256:string;
}
async function sourceHash(source:Source):Promise<string> {
  const value=JSON.stringify({id:source.id,kind:source.kind,title:source.title,text:source.text});
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
/** 按完整非空行提供上下文单元，不在句中截断；超长行留在原资料中，不生成残缺片段。 */
export async function sourceFragments(sources:Source[]):Promise<SourceFragment[]> {
  const result:SourceFragment[]=[];
  for(const source of currentSources(sources)) {
    if(!['customer','simulated','official'].includes(source.kind))continue;
    const sha256=await sourceHash(source);let offset=0;
    for(const line of source.text.split('\n')) {
      const value=line.trim(),start=offset+line.indexOf(value);offset+=line.length+1;
      if(!value||value.length>2000)continue;
      result.push({fragmentId:`F${sha256.slice(0,20)}_${start}`,sourceId:source.id,role:source.kind==='official'?'official':'customer',title:source.title,text:value,sourceStart:start,sourceEnd:start+value.length,sha256});
    }
  }
  check(result.length<=300,'可引用原文较多，请缩小本轮资料范围。');return result;
}
function render(fragment:SourceFragment):string {
  // 资料名作为文字显示，不能借Markdown语法伪造归属或插入章节。
  const title=fragment.title.replace(/[\\`*_{}\[\]<>#|]/g,'').replace(/[\r\n]+/g,' ');
  return `> ${fragment.role==='official'?'产品资料原文':'客户资料原文'}｜${title}\n> ${fragment.text.replace(/\n/g,'\n> ')}`;
}
export function parseSourceBindings(value:unknown):SourceBinding[] {
  const rows=list(value,40).map(raw=>{
    const b=object(raw,['blockId','sourceId','fragmentId','sha256','sourceStart','sourceEnd','start','end']);
    check(typeof b.sha256==='string'&&/^[a-f0-9]{64}$/.test(b.sha256),'来源版本摘要不合法。');
    const binding={blockId:id(b.blockId),sourceId:id(b.sourceId),fragmentId:id(b.fragmentId),sha256:b.sha256,sourceStart:integer(b.sourceStart,'原文起点',0,12000),sourceEnd:integer(b.sourceEnd,'原文终点',1,12000),start:integer(b.start,'绑定起点',0,18000),end:integer(b.end,'绑定终点',1,18000)};
    check(binding.end>binding.start&&binding.sourceEnd>binding.sourceStart,'来源绑定边界不合法。');return binding;
  });
  check(new Set(rows.map(b=>b.blockId)).size===rows.length,'来源绑定块重复。');
  const sorted=[...rows].sort((a,b)=>a.start-b.start);check(sorted.every((b,i)=>i===0||b.start>=sorted[i-1]!.end),'来源绑定块不能重叠。');return rows;
}
/** 兼容旧片段占位符编写；绑定正文与元数据由程序生成，不接受模型自报已核验。 */
export async function composeSourceDraft(sources:Source[],draft:Draft,recommendation?:unknown):Promise<Draft> {
  const raw=text(draft.content,'方案正文',18000);
  const input=raw.split(/(?=^#{1,4} )/m).filter(section=>!/^#{1,4} [^\n]{1,80}\s*$/.test(section)).join('').trim();
  const fragments=await sourceFragments(sources),bindings:SourceBinding[]=[];let content='',offset=0;
  const pattern=/\{\{source:([^{}]+)\}\}/g;
  for(const match of input.matchAll(pattern)) {
    content+=input.slice(offset,match.index);const f=fragments.find(f=>f.fragmentId===match[1]);check(f,'原文片段已变化或不存在，请重新读取来源。');
    check(!bindings.some(b=>b.fragmentId===f.fragmentId),'同一原文只引用一次，避免重复堆叠。');
    const block=render(f),start=content.length;content+=block;
    bindings.push({blockId:`bound-${bindings.length+1}`,sourceId:f.sourceId,fragmentId:f.fragmentId,sha256:f.sha256,sourceStart:f.sourceStart,sourceEnd:f.sourceEnd,start,end:content.length});offset=match.index!+match[0].length;
  }
  content+=input.slice(offset);
  // 事实与能力部分只允许章节和来源选择；AI建议单独组稿，不能混进事实段重新陈述。
  const outline=input.replace(pattern,'').split('\n').filter(line=>line.trim());
  check(outline.every(line=>/^#{1,4} [^\n]{1,80}$/.test(line)),'来源章节只写标题与{{source:fragmentId}}；方案建议请放recommendation，不在正文另写事实、范围或产品流程。');
  if(recommendation!==undefined&&recommendation!=='')content+=`\n\n## 方案建议\n\n${text(recommendation,'方案建议',4000)}`;
  check(!content.includes('{{source:'),'原文占位符不完整，请使用读取结果中的完整片段ID。');
  check(bindings.some(b=>fragments.find(f=>f.fragmentId===b.fragmentId)?.role==='customer')&&bindings.some(b=>fragments.find(f=>f.fragmentId===b.fragmentId)?.role==='official'),'新起稿和明确全文改写须选择客户资料与产品资料原文；不要把客户诉求写成产品能力。');
  check(content.length<=18000,'方案较长，请减少重复引用。');const standard=sources.filter(s=>s.kind==='method').at(-1);check(standard,'缺少当前方案写作标准。');
  const sourceIds=[...new Set([...bindings.map(b=>b.sourceId),standard.id])];
  return {...draft,content,sourceIds,sourceBindings:bindings};
}
/** 新稿使用完整正文及明确来源；旧占位符编写继续走逐字绑定合同，二者不混充。 */
export async function composePresalesDraft(sources:Source[],draft:Draft,recommendation?:unknown):Promise<Draft> {
  const raw=text(draft.content,'方案正文',18000);
  if(raw.includes('{{source:'))return composeSourceDraft(sources,draft,recommendation);
  check(recommendation===undefined||recommendation==='','完整方案请直接写入正文，不另传旧版 recommendation。');
  const heading=/^#\s+([^\r\n]+)(?:\r?\n|$)/.exec(raw);
  // 总标题由独立 title 字段提供，仅消除完全相同的首行副本，不改写业务章节。
  const content=text(heading?.[1]?.trim()===draft.title.trim()?raw.slice(heading[0].length):raw,'方案正文',18000),selected=list(draft.sourceIds,20).map(id),current=currentSources(sources);
  check(selected.length&&new Set(selected).size===selected.length,'每份方案需要准确且不重复的来源。');
  check(selected.every(key=>current.some(source=>source.id===key)),'方案来源不存在或已经更新，请使用当前 sources 中的来源标识。');
  const cited=current.filter(source=>selected.includes(source.id)),standard=current.filter(source=>source.kind==='method').at(-1);
  check(standard,'缺少当前方案写作标准。');
  check(cited.some(source=>['customer','simulated'].includes(source.kind))&&cited.some(source=>source.kind==='official'),'方案须关联客户资料和产品资料，写作示范不能替代业务依据。');
  // 标准由用户当前选择决定，模型不承担在默认与自带标准之间复制正确编号的工作。
  const sourceIds=[...selected.filter(key=>current.find(source=>source.id===key)!.kind!=='method'),standard.id];
  check(sourceIds.length<=20,'方案关联资料最多20份，请选择本稿实际使用的资料。');
  return {kind:draft.kind,title:draft.title,content,sourceIds};
}
/** 只归一化引用标记后的缩进，保留正文、标点、内部空格及原始位置映射。 */
function quoteEncoding(value:string):{content:string;boundaries:number[]} {
  let content='';const boundaries=[0];
  for(let i=0;i<value.length;) {
    if(value[i]==='>'&&(i===0||value[i-1]==='\n')) {
      content+='>';boundaries.push(++i);
      while(value[i]===' '||value[i]==='\t')i++;
      content+=' ';boundaries.push(i);
    }else{content+=value[i]!;boundaries.push(++i);}
  }
  return {content,boundaries};
}
export async function assertSourceBindings(sources:Source[],draft:Draft):Promise<void> {
  if(draft.sourceBindings===undefined)return;
  const bindings=parseSourceBindings(draft.sourceBindings),fragments=await sourceFragments(sources);
  for(const b of bindings) {
    const f=fragments.find(f=>f.fragmentId===b.fragmentId&&f.sourceId===b.sourceId);
    check(f&&f.sha256===b.sha256&&f.sourceStart===b.sourceStart&&f.sourceEnd===b.sourceEnd&&draft.sourceIds.includes(b.sourceId),'绑定来源或版本已变化，请重新选择当前获权原文。');
    check(quoteEncoding(draft.content.slice(b.start,b.end)).content===quoteEncoding(render(f)).content,'绑定原文已被改动，不能继续保留原文核验标记。');
  }
}
/** 人工编辑与移位只保留唯一且完整的原文块；不猜测同义改写，也不静默认证新文字。 */
export function retainSourceBindings(draft:Draft,content:string):Draft {
  if(draft.sourceBindings===undefined)return {...draft,content};
  const encoded=quoteEncoding(content);
  const sourceBindings=draft.sourceBindings.flatMap(b=>{
    const old=quoteEncoding(draft.content.slice(b.start,b.end)).content;if(!old)return [];
    const index=encoded.content.indexOf(old);
    if(index<0||encoded.content.indexOf(old,index+1)>=0)return [];
    return [{...b,start:encoded.boundaries[index]!,end:encoded.boundaries[index+old.length]!}];
  });
  return {...draft,content,sourceBindings};
}
export function assertBoundTextPreserved(draft:Draft,content:string):void {
  check(retainSourceBindings(draft,content).sourceBindings?.length===(draft.sourceBindings?.length??undefined),'普通AI修改不能改写已绑定原文；请修改建议段，或在用户明确全文修改时重新选择来源。');
}
