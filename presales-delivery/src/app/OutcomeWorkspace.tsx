import {useEffect,useRef,useState} from 'react';
import {openExternalUrl} from '@77-zhike/app-sdk/client';
import type {Artifact,DeliveryCase} from '../domain/types.js';
import type {DeliveryController} from './useDelivery.js';
import {CandidateReview,Field,Group,Sources} from './components.js';
import {Action} from './controls.js';
import {DocumentReader} from './DocumentReader.js';
import {DocumentDiff} from './DocumentDiff.js';
import {SourceEditor,Requirements,Pricing,CommitmentEditor,type MemberChoice} from './SalesWork.js';
import {DeliveryWork} from './DeliveryWork.js';
import {documentLabels} from '../domain/business-pack.js';
import {call} from './api.js';
import {DocumentWorkEditor} from './DocumentWorkEditor.js';
import {DocumentPdf} from './DocumentPdf.js';
import {PresalesMaterials} from './PresalesMaterials.js';
import {BusinessSources} from './BusinessSources.js';
import type {DocumentAIController} from './useDocumentAI.js';

function SavedDocument({doc,s,c,documentAI,presales=false}:{doc:Artifact;s:DeliveryCase;c:DeliveryController;documentAI:DocumentAIController;presales?:boolean}) {
  const [editing,setEditing]=useState(false),[compare,setCompare]=useState(false),[content,setContent]=useState(doc.content),[title,setTitle]=useState(doc.title);
  const before=s.artifacts.slice(0,s.artifacts.findIndex(d=>d.id===doc.id)).filter(d=>d.kind===doc.kind).at(-1);
  const unsaved=content!==doc.content||title!==doc.title;
  const frozen=s.commitment&&[s.commitment.solution.id,s.commitment.scope.id,s.commitment.handover.id].includes(doc.id);
  return <section className="saved-document"><div className="document-toolbar"><div><p className="muted">{presales?'售前方案':documentLabels[doc.kind]} · {new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai'}).format(new Date(doc.createdAt))}</p><h2>{doc.title}</h2></div>
    <div className="actions"><Action disabled={c.busy} onClick={()=>setEditing(!editing)}>{editing?'阅读成果':'编辑与 AI 修改'}</Action>{before&&<Action onClick={()=>{setEditing(false);setCompare(!compare);}}>{compare?'收起对照':'前后对照'}</Action>}<Action disabled={c.busy} onClick={()=>c.run(async()=>{const file=await call<{url:string}>('export',{opportunityId:s.opportunityId,artifactId:doc.id});await openExternalUrl(file.url);})}>导出 HTML</Action></div></div>
    <DocumentPdf opportunityId={s.opportunityId} artifactId={doc.id} unsaved={unsaved}/>
    {s.commitment&&['solution','scope','handover'].includes(doc.kind)&&<p className="document-note">{frozen?'这是成交时采用的版本。修订会另存工作稿，原成交包保持可回查。':'这是后续工作稿。成交包仍保留当时选定的版本，本稿不会替换原承诺。'}</p>}
    {editing?<div className="editor"><Field label="修订标题" value={title} onChange={setTitle}/><DocumentWorkEditor documentId={doc.id} label="修订正文" value={content} onChange={setContent} disabled={c.busy} ai={documentAI} target={{type:'artifact',artifactId:doc.id}}/><Action className="primary" disabled={c.busy||!title.trim()||!content.trim()||!unsaved} onClick={()=>{const updated=documentAI.draft(doc.id,doc,content);void c.save({type:'revise',artifactId:doc.id,title,content,...(updated.sourceBindings!==undefined?{sourceIds:updated.sourceIds,sourceBindings:updated.sourceBindings}:{})});}}>另存修订版</Action><p className="muted">可直接修改或选中文字交给 AI。当前未保存稿会随本轮要求一并读取。</p></div>:compare&&before?<DocumentDiff before={before.content} after={doc.content} onRework={async()=>setEditing(true)}/>:<DocumentReader content={unsaved?content:doc.content}/>}
    <details><summary>资料依据与历史</summary>{doc.sourceBindings!==undefined&&<p className="muted">{doc.sourceBindings.length} 处保留来源原文；此记录不表示整篇方案已获客户确认。</p>}<p>{doc.sourceIds.map(id=>s.sources.find(v=>v.id===id)?.title ?? id).join('；')}</p><p className="muted">本成果基于业务第 {doc.basis} 版，历史共 {s.artifacts.filter(d=>d.kind===doc.kind).length} 份。</p></details>
  </section>;
}
export function OutcomeWorkspace({c,members,onSaved,documentAI,onResume,presales=false}:{presales?:boolean;c:DeliveryController;members:MemberChoice[];onSaved?: (title:string)=>Promise<void>;documentAI:DocumentAIController;onResume:()=>void}) {
  const [tab,setTab]=useState('saved'),[kind,setKind]=useState(''),s=c.data!;
  const hadCandidate=useRef(false);
  useEffect(()=>{if(c.candidate)setTab('review');else if(hadCandidate.current)setTab('saved');hadCandidate.current=!!c.candidate;},[c.candidate?.basis,c.candidate?.purpose,!!c.candidate]);
  const latest=(presales?['initial']:Object.keys(documentLabels)).flatMap(key=>{const doc=s.artifacts.filter(d=>d.kind===key).at(-1);return doc?[doc]:[];});
  const current=latest.some(d=>d.kind===kind)?kind:latest.at(-1)?.kind;
  return <div className="outcomes"><nav className="outcome-tabs" aria-label="成果工作区">{[['review',`待审阅${c.candidate?' · 有新成果':''}`],['saved','已保存成果'],['sources','资料'],['confirm','业务确认']].filter(([id])=>!presales||id!=='confirm').map(([id,label])=><Action key={id} aria-current={tab===id?'page':undefined} onClick={()=>setTab(id!)}>{label}</Action>)}</nav>
    <div hidden={tab!=='review'}>{c.candidate?<CandidateReview presales={presales} key={c.candidateEpoch} c={c} documentAI={documentAI}/>:<div className="outcome-empty"><h2>把具体工作交给 AI</h2><p>{presales?'在会话中说明方案要求。新稿和修改建议会出现在这里，可继续编辑或采用。':'在工作会话中准备方案、整理调研或核对结果，新成果会出现在这里，供你直接修改和采用。'}</p><div className="actions"><Action disabled={c.busy} onClick={()=>{void c.pickup();}}>取回待审阅成果</Action><Action onClick={onResume}>返回会话继续处理</Action></div>{c.fault&&<p role="alert">{c.fault}</p>}</div>}</div>
    <div hidden={tab!=='saved'}>{latest.length?<><nav className="material-index" aria-label="选择成果">{latest.map(doc=><Action key={doc.kind} aria-current={current===doc.kind?'page':undefined} onClick={()=>setKind(doc.kind)}>{presales?'售前方案':documentLabels[doc.kind]}</Action>)}</nav>{latest.map(doc=><div hidden={doc.kind!==current} key={doc.id}><SavedDocument presales={presales} doc={doc} s={s} c={c} documentAI={documentAI}/></div>)}</>:<div className="outcome-empty"><h2>{presales?'尚未保存方案':'从一份初步建议开始'}</h2><p>{presales?'在资料中提供产品文档与方案要求，然后在会话中交代起稿。审阅并采用后，可在这里继续编辑和导出。':'AI 会结合已有客户资料和企业产品知识准备初稿。采用后，成果在这里持续保留。'}</p></div>}</div>
    <div hidden={tab!=='sources'}>{presales?<PresalesMaterials c={c}/>:<>{tab==='sources'&&<BusinessSources key={s.opportunityId} opportunityId={s.opportunityId} c={c}/>}<Group title="补充客户资料" description="客户沟通保存到本商机笔记，并关联为文书来源；内部要求保留在工作会话。"><SourceEditor c={c} onSaved={onSaved}/></Group><Group title="App 已保存资料"><Sources sources={s.sources}/></Group></>}</div>
    {!presales&&<div hidden={tab!=='confirm'}><p className="document-note">AI 整理工作稿，你决定业务承诺、负责人和验收结果。</p><Requirements c={c} s={s}/><Pricing c={c} s={s}/><CommitmentEditor c={c} s={s} members={members}/><DeliveryWork c={c} s={s} members={members}/></div>}
  </div>;
}
