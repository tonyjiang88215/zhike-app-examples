import { useEffect, useRef, useState } from 'react';
import { openExternalUrl } from '@77-zhike/app-sdk/client';
import type { ReactNode } from 'react';
import type { DeliveryCase, Draft, Source } from '../domain/types.js';
import type { DeliveryController } from './useDelivery.js';
import { documentLabels } from '../domain/business-pack.js';
import {DocumentReader} from './DocumentReader.js';
import {DocumentDiff} from './DocumentDiff.js';
import {SuggestionReview} from './SuggestionReview.js';
import {PreflightSummary} from './PreflightSummary.js';
import {candidateNeedsSave} from '../domain/preflight.js';
import {Action,TextSegment,useEvent} from './controls.js';
import type {NativeDOMEvent} from '@77-zhike/app-sdk/ui';
import {DocumentWorkEditor} from './DocumentWorkEditor.js';
import type {DocumentAIController} from './useDocumentAI.js';
import {currentSources} from '../domain/record-sources.js';

export function Field({label,value,onChange,area=false,type='text',disabled=false}:{label:string;value:string;onChange:(v:string)=>void;area?:boolean;type?:string;disabled?:boolean}) {
  const change=useEvent<NativeDOMEvent>(event=>onChange(event.target.value));
  if(area)return <LongText label={label} value={value} onChange={onChange} disabled={disabled}/>;
  return <label className="field"><span>{label}</span><input type={type} value={value} maxLength={1000} disabled={disabled} onChange={change}/></label>;
}
/** NativeDOM 输入事件有 4096 字符快照上限，长材料按有界片段编辑，不能截断未编辑部分。 */
function parts(value:string):string[] {
  const output:string[]=[];let start=0;
  while(start<value.length){let end=Math.min(start+3000,value.length);const code=value.charCodeAt(end-1);if(end<value.length && code>=0xd800 && code<=0xdbff)end--;output.push(value.slice(start,end));start=end;}return output.length?output:[''];
}
function LongText({label,value,onChange,disabled}:{label:string;value:string;onChange:(v:string)=>void;disabled:boolean}) {
  const [chunks,setChunks]=useState(()=>parts(value)),lastSent=useRef(value);
  useEffect(()=>{if(value!==lastSent.current){setChunks(parts(value));lastSent.current=value;}},[value]);
  const update=(index:number,text:string)=>{const next=chunks.map((part,i)=>i===index?text:part);lastSent.current=next.join('');setChunks(next);onChange(lastSent.current);};
  return <div className="long-text">{chunks.map((chunk,index)=><TextSegment key={index} label={`${label}${chunks.length>1?` · 第 ${index+1} 部分`:''}`} value={chunk} disabled={disabled} onChange={value=>update(index,value)}/>)}{chunks.length<6&&<Action className="link" disabled={disabled} onClick={()=>setChunks([...chunks,''])}>添加正文段落</Action>}</div>;
}
export function Select({label,value,options,onChange,disabled=false}:{label:string;value:string;options:{id:string;name:string}[];onChange:(v:string)=>void;disabled?:boolean}) {
  const change=useEvent<NativeDOMEvent>(event=>onChange(event.target.value));
  return <label className="field"><span>{label}</span><select value={value} onChange={change} disabled={disabled}><option value="">请选择</option>{options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>;
}
export function SourceSelect({s,value,onChange,label='依据资料'}:{s:DeliveryCase;value:string;onChange:(v:string)=>void;label?:string}) {
  return <Select label={label} value={value} onChange={onChange} options={currentSources(s.sources).filter(s=>['customer','simulated'].includes(s.kind)).map(s=>({id:s.id,name:s.title}))}/>;
}
export function Group({title,description,children}:{title:string;description?:string;children:ReactNode}) {return <section className="group"><header><h2>{title}</h2>{description&&<p>{description}</p>}</header>{children}</section>;}
export const money=(cents:number)=>new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY'}).format(cents/100);
export function Sources({sources}:{sources:readonly Source[]}) {
  return <div className="source-list">{sources.map(source=><details key={source.id}><summary><span>{source.title}</span><small>{source.kind==='official'?'产品资料（适用范围需核实）':source.kind==='method'?'方法参考':source.kind==='simulated'?'模拟资料':source.recordSource?'CRM业务原文':'客户资料'}</small></summary><p className="prose">{source.text}</p>{source.inputReference&&<p className="muted">已与解析原文核对 · 片段{source.inputReference.reference.segmentOrdinal} · 原件权限逐次复核；不等于客户确认。</p>}{source.recordSource&&<p className="muted">{source.recordSource.kind==='notes'?'商机笔记原文':'商机活动摘要'} · 保存时来源更新时间：{new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'short'}).format(new Date(source.recordSource.updatedAt))}{currentSources(sources).some(s=>s.id===source.id)?'':' · 历史来源版本'}</p>}{source.url&&<Action type="button" className="link" onClick={()=>openExternalUrl(source.url!)}>打开原始页面</Action>}</details>)}</div>;
}
export function CandidateReview({c,documentAI,presales=false}:{c:DeliveryController;documentAI:DocumentAIController;presales?:boolean}) {
  const value=c.candidate;
  const [selected,setSelected]=useState(0),[editing,setEditing]=useState(false),[full,setFull]=useState(false);
  if(!value)return null;
  const index=Math.min(selected,Math.max(0,value.documents.length-1)),doc=value.documents[index];
  const old=doc?[...c.data?.artifacts ?? []].reverse().find(d=>d.kind===doc.kind):null;
  const count=value.documents.length+Object.values(value.changes ?? {}).reduce((n,rows)=>n+rows.length,0);
  const needsSave=!!c.data&&candidateNeedsSave(c.data,value);
  const update=(key:'title'|'content',text:string)=>c.setCandidate({...value,documents:value.documents.map((d,i)=>i===index?(key==='content'?documentAI.draft(`draft-${d.kind}`,d,text):{...d,title:text}):d)});
  return <section className="candidate work-candidate" aria-label="本次材料候选"><div className="row"><div><h2>审阅本轮成果</h2><p>{count} 项成果与建议{value.documents.some(d=>c.data?.artifacts.some(a=>a.kind===d.kind))?' · 修订优先显示差异':''}</p></div><Action className="link" disabled={c.busy} onClick={()=>c.setCandidate(null)}>暂不采用</Action></div>
    {!!value.questions.length&&<div className="open-questions"><h3>需要你判断</h3><ul>{value.questions.map((q,i)=><li key={i}>{q}</li>)}</ul></div>}
    {c.review&&<PreflightSummary review={c.review} changed={c.reviewChanged} sources={c.data?.sources??[]}/>}
    <SuggestionReview c={c}/>
    {!!value.documents.length&&<><nav className="outcome-tabs" aria-label="本次成果">{value.documents.map((d,i)=>{const previous=c.data?.artifacts.filter(a=>a.kind===d.kind).at(-1);return <Action key={d.kind} aria-current={index===i?'page':undefined} onClick={()=>{setSelected(i);setEditing(false);setFull(false);}}>{documentLabels[d.kind]}{previous&&d.title===previous.title&&d.content===previous.content?' · 未改动':''}</Action>;})}</nav>
    {doc&&<><div className="document-toolbar"><h2>{doc.title}</h2><div className="actions"><Action disabled={c.busy} onClick={()=>setEditing(!editing)}>{editing?'结束编辑':'编辑与 AI 修改'}</Action>{old&&<Action onClick={()=>setFull(!full)}>{full?'只看差异':'阅读完整新稿'}</Action>}</div></div>
      {old&&old.title!==doc.title&&<p className="document-note">标题由「{old.title}」改为「{doc.title}」</p>}
      {old&&(old.title!==doc.title||old.content!==doc.content)&&<Action className="link" disabled={c.busy} onClick={()=>c.setCandidate({...value,documents:value.documents.map((d,i)=>i===index?{kind:old.kind,title:old.title,content:old.content,sourceIds:[...old.sourceIds],...(old.sourceBindings!==undefined?{sourceBindings:old.sourceBindings}:{})}:d)})}>本份沿用已保存稿</Action>}
      {editing?<div className="editor"><Field label="材料名称" value={doc.title} onChange={v=>update('title',v)}/><DocumentWorkEditor key={doc.kind} documentId={`draft-${doc.kind}`} label="材料正文" value={doc.content} onChange={v=>update('content',v)} disabled={c.busy} ai={documentAI} target={{type:'draft',kind:doc.kind}}/></div>:old&&!full?<DocumentDiff before={old.content} after={doc.content} onRework={async()=>setEditing(true)}/>:<DocumentReader content={doc.content}/>}
      <details><summary>查看资料来源</summary>{doc.sourceBindings!==undefined&&<p className="muted">{doc.sourceBindings.length} 处原文绑定；手工改写的段落不保留绑定，建议段不代表已确认事实。</p>}<p>{doc.sourceIds.map(id=>c.data?.sources.find(s=>s.id===id)?.title ?? id).join('；')}</p></details></>}
    </>}
    <div className="review-actions">{needsSave?<><p className="muted">{presales?'采用后保存当前方案及来源版本。':<>本次保存整轮 {value.documents.length} 份材料、{count-value.documents.length} 条建议，包含其他页签中的内容。成交、验收与服务接收分别确认。</>}</p><Action className="primary" disabled={c.busy||!count||value.basis!==c.data?.version} onClick={()=>{void c.save({type:'adopt',candidate:value});}}>{value.documents.length?'采用并保存材料':'采用并保存建议'}</Action></>:<p role="status">文书与依据均沿用已保存版本，无需重复保存，可以直接继续工作。</p>}{value.basis!==c.data?.version&&<p role="alert">资料有了新变化，请让 AI 重新核对。当前修改仍保留。</p>}</div>
  </section>;
}
export function Artifacts({s}:{s:DeliveryCase}) {
  return <div className="artifact-list">{[...s.artifacts].reverse().map(doc=><details key={doc.id}><summary><span>{doc.title}</span><small>{doc.id} · 基于第 {doc.basis} 版</small></summary><DocumentReader content={doc.content}/><p className="muted">来源：{doc.sourceIds.map(id=>s.sources.find(v=>v.id===id)?.title ?? id).join('、')}</p></details>)}{!s.artifacts.length&&<p className="empty">首次沟通后即可准备初步建议，采用后在这里保留版本。</p>}</div>;
}
export function QuoteView({quote}:{quote:DeliveryCase['quotes'][number]}) {
  return <details><summary><span>{quote.title}{quote.simulated?' · 模拟':''}</span><strong>{money(quote.totalCents)}</strong></summary><ul>{quote.lines.map((line,i)=><li key={i}>{line.name} · {line.quantity} {line.unit} × {money(line.unitCents)}</li>)}</ul><p>未税 {money(quote.subtotalCents)} + 税额 {money(quote.taxCents)}（{quote.taxBasisPoints/100}%）</p></details>;
}
