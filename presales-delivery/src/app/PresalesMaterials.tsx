import {useState} from 'react';
import type {DeliveryCase} from '../domain/types.js';
import type {DeliveryController} from './useDelivery.js';
import {activePresalesStandard} from '../domain/presales.js';
import {materialCatalog} from '../domain/material-catalog.js';
import {call} from './api.js';
import {Action} from './controls.js';
import {Field} from './components.js';
import {BusinessSources} from './BusinessSources.js';
import {DocumentReader} from './DocumentReader.js';
import writingReferences from '../domain/authoring-references.json';
import type {PreparedMaterial} from '../domain/prepared-materials.js';
import {MaterialPurposeActions} from './MaterialPreparationStatus.js';
export function PresalesMaterials({c,usedSourceIds=[],onAddFiles,section='sources',preparedMaterials=[],onClarify}:{c:DeliveryController;usedSourceIds?:string[];onAddFiles?:()=>void;section?:'sources'|'standard';preparedMaterials?:PreparedMaterial[];onClarify?:(item:PreparedMaterial,role:'auto'|'company'|'customer'|'standard'|'internal')=>Promise<void>}){
 const [role,setRole]=useState<'company'|'customer'|'standard'>('company'),[title,setTitle]=useState(''),[body,setBody]=useState('');
 const state=c.data!,standard=activePresalesStandard(state),materials=materialCatalog(state.sources,usedSourceIds,standard.id);
 const documents=materials.filter(group=>group.origin==='attachment'||group.sources.some(source=>source.id!==standard.id));
 const roleLabel=(kind:string)=>kind==='official'?'产品与解决方案':kind==='method'?'方案结构与标准':kind==='internal'?'内部资料':kind==='simulated'?'模拟资料':'客户需求与沟通';
 async function save(){await c.run(async()=>{const value=await call<DeliveryCase>('provide-presales-material',{opportunityId:c.targetId,role,title,text:body});c.acceptSources(value);setTitle('');setBody('');});}
 return <div className="presales-materials">
  <p className="proposal-material-intro">添加文档后独立整理，已就绪资料供本商机使用；这里查看原文、用途和方案关联。</p>
  <div className="actions">{onAddFiles&&<Action className="primary" onClick={onAddFiles}>在对话中添加文件</Action>}<Action disabled={c.busy} onClick={()=>c.run(async()=>{const latest=await call<{state:DeliveryCase}>('start-presales',{opportunityId:c.targetId});c.acceptSources(latest.state);})}>更新 CRM 资料</Action></div>
  <section hidden={section!=='sources'} className="proposal-material-section"><h3>客户与产品资料</h3><p className="muted">{documents.length?`${documents.length} 份已保存资料 · ${documents.filter(group=>group.usedSourceIds.length).length} 份已关联当前稿`:'尚无补充正文。可添加客户纪要、产品说明或技术资料。'}</p><div className="proposal-source-list">{documents.map(group=><details key={group.id}><summary><span>{group.title}{materials.filter(item=>item.title===group.title).length>1?`（同名资料 ${materials.filter(item=>item.title===group.title).findIndex(item=>item.id===group.id)+1}）`:''}</span><small>{[...new Set(group.sources.map(source=>roleLabel(source.kind)))].join('、')} · {group.origin==='attachment'?(group.sources.some(source=>source.materialReference)?`独立整理 · ${group.sources.reduce((sum,source)=>sum+(source.materialReference?.ordinals.length??0),0)} 个解析片段`:`上传文档 · 已保存 ${group.sources.length} 条原文引用`):group.origin==='crm'?'CRM 沟通记录':group.origin==='reference'?'历史结构参考':'已保存正文'} · {group.usedSourceIds.length?'当前稿已关联':'当前稿未关联'}</small>{!!group.staleSourceIds.length&&<small className="proposal-source-warning">原记录已更新，当前稿仍引用旧版</small>}</summary>
   <p className="muted">用途：{[...new Set(group.sources.map(source=>roleLabel(source.kind)))].join('、')}。{group.origin==='attachment'?(group.sources.some(source=>source.materialReference)?'以下是本次整理读取的解析原文。用途为 AI 分析结果，可回查原文；整理完成不代表客户已确认或产品能力已获认证。':'以下仅为已核验出处的原句，不代表全文已读取或业务含义已确认。原文件保留在上传会话中。'):group.origin==='crm'?'CRM 原记录保留；本 App 保存的是当时读取的正文版本。活动记录仅含摘要，不代表完整录音转写。':'以下正文保存在当前商机的 App 资料版本中，未核验外部原件。'}</p>
   {group.sources.map(source=><section className="proposal-source-excerpt" key={source.id}><div className="row"><strong>{roleLabel(source.kind)}{source.inputReference?` · 片段 ${source.inputReference.reference.segmentOrdinal}`:''}</strong><span className="muted">{source.id===standard.id?'本次标准':usedSourceIds.includes(source.id)?'当前稿已关联':'未关联当前稿'}{group.staleSourceIds.includes(source.id)?' · 旧版':source.recordSource?' · 最新读取版':''}</span></div><pre className="prose">{source.text}</pre></section>)}
   {onClarify&&preparedMaterials.filter(item=>group.sources.some(source=>source.materialReference?.preparationId===item.preparationId)).map(item=><details key={item.preparationId}><summary>更正资料用途</summary><p className="muted">按你选择的用途重新整理，保留原件与旧整理结果，不自动改写方案。</p><MaterialPurposeActions item={item} disabled={c.busy} onClarify={(material,role)=>c.run(()=>onClarify(material,role)).then(()=>{})}/></details>)}
  </details>)}</div></section>
  <p className="muted">新增资料不自动改写方案。请在对话中说明如何使用；关联情况会随修订更新。</p>
  <section hidden={section!=='standard'} className="proposal-material-section"><h3>编写标准与示范</h3>
  {state.sources.filter(source=>source.kind==='method'&&source.id!==standard.id).map(source=><div key={source.id} className="row"><span>{source.title}</span><Action disabled={c.busy} onClick={()=>c.run(async()=>{c.acceptSources(await call<DeliveryCase>('select-presales-standard',{opportunityId:c.targetId,sourceId:source.id}));})}>采用此标准</Action></div>)}
  <details><summary>本次标准：{standard.title}</summary><p className="muted">参考状态，未经企业核准。方案版本关联本次标准的准确内容。</p><pre className="prose">{standard.text}</pre></details>
  <details className="proposal-writing-reference"><summary>编写参考与完整示范</summary><p className="muted">用于方案结构、表达和质量参考。示范中的客户、数字和产品说明不作为当前项目依据；本次选择的企业标准优先。</p>{writingReferences.references.map(reference=><details key={reference.kind}><summary>{reference.title}</summary><DocumentReader content={reference.text}/></details>)}</details>
  </section>
  <details className="proposal-paste"><summary>粘贴资料</summary>
  <div className="goal-actions">{([['company','企业产品资料'],['customer','客户补充'],['standard','方案标准']] as const).map(([value,label])=><Action key={value} disabled={c.busy||!!body.trim()} aria-current={role===value?'page':undefined} onClick={()=>setRole(value)}>{label}</Action>)}</div>
  <Field label="文档名称" value={title} onChange={setTitle} disabled={c.busy}/><Field area label="文档正文" value={body} onChange={setBody} disabled={c.busy}/>
  <p className="muted">可粘贴产品介绍、解决方案、白皮书或Markdown；首版不读取网址。仅有链接或尚未解析的附件不算正文。</p>
  <Action className="primary" disabled={c.busy||!!c.pending||!title.trim()||!body.trim()} onClick={save}>保存资料供方案使用</Action>
  <p className="muted">本次保存到当前商机的App资料版本，不发布企业共享知识，不创建客户确认或CRM笔记。</p>
  </details>

  <details><summary>查看CRM字段、沟通与读取范围</summary><p className="muted">自动读取当前商机及客户公共沟通，每类至多 5 页，本次最多关联 60 条沟通。另一商机专属沟通不带入；以下列表可继续核对原文与事实快照的读取范围。</p><BusinessSources opportunityId={c.targetId}/></details>
  <p className="proposal-material-footnote">支持 Word、PDF、Markdown、TXT。原件与解析版本保留在附件服务，整理结果独立保存，当前商机只关联所用版本。资料不自动回写 CRM 或共享到企业。</p>
 </div>;
}
