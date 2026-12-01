import {useEffect,useRef,useState} from 'react';
import type {Artifact,Candidate,Draft} from '../domain/types.js';
import {candidateNeedsSave} from '../domain/preflight.js';
import {currentSources} from '../domain/record-sources.js';
import {materialCatalog} from '../domain/material-catalog.js';
import {activePresalesStandard} from '../domain/presales.js';
import type {DeliveryController} from './useDelivery.js';
import type {DocumentAIController} from './useDocumentAI.js';
import {Action,useEvent} from './controls.js';
import type {NativeDOMEvent} from '@77-zhike/app-sdk/ui';
import {DocumentWorkEditor} from './DocumentWorkEditor.js';
import {DocumentReader} from './DocumentReader.js';
import {DocumentDiff} from './DocumentDiff.js';
import {PresalesMaterials} from './PresalesMaterials.js';
import {DocumentPdf} from './DocumentPdf.js';
import type {PreparedMaterial} from '../domain/prepared-materials.js';

export type PresalesPanel='sources'|'standard'|'history'|null;
function ProposalTitle({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled:boolean}){
 const change=useEvent<NativeDOMEvent>(event=>onChange(event.target.value.replace(/\n/g,' ')));
 return <label className="field"><span>方案标题</span><textarea value={value} rows={2} maxLength={160} disabled={disabled} onChange={change}/></label>;
}
export function PresalesCanvas({c,documentAI,assistantVisible,showAssistant,request,canDiscuss,panel:controlledPanel,onPanelChange,historyId:controlledHistory,onHistoryChange,switchRequest=0}:{c:DeliveryController;documentAI:DocumentAIController;assistantVisible:boolean;showAssistant:()=>void;request:(text:string)=>void;canDiscuss:boolean;panel?:PresalesPanel;onPanelChange?:(panel:PresalesPanel)=>void;historyId?:string;onHistoryChange?:(id:string)=>void;switchRequest?:number}){
 const s=c.data!,versions=s.artifacts.filter(d=>d.kind==='initial'),saved=versions.at(-1);
 const draft=c.candidate?.documents.find(d=>d.kind==='initial')??saved;
 const changed=!!c.candidate&&candidateNeedsSave(s,c.candidate);
 const [localPanel,setLocalPanel]=useState<PresalesPanel>(null),[localHistory,setLocalHistory]=useState(''),[switching,setSwitching]=useState(false),[outline,setOutline]=useState(false);
 const historyId=controlledHistory??localHistory,setHistoryId=onHistoryChange??setLocalHistory;
 useEffect(()=>{if(switchRequest)setSwitching(true);},[switchRequest]);
 const panel=controlledPanel===undefined?localPanel:controlledPanel,setPanel=onPanelChange??setLocalPanel;
 const [pdf,setPdf]=useState<Artifact|null>(null),[comparison,setComparison]=useState<{before:Draft;candidate:Candidate|null}|null>(null);
 const previous=useRef({epoch:c.candidateEpoch,draft,candidate:c.candidate,savedId:saved?.id});
 useEffect(()=>{
  if(saved&&!c.candidate){
   const {kind,title,content,sourceIds,sourceBindings}=saved;
   c.setCandidate({opportunityId:s.opportunityId,basis:s.version,purpose:'customer',documents:[{kind,title,content,sourceIds,...(sourceBindings!==undefined?{sourceBindings}:{})}],questions:[]});
  }
 },[saved?.id,c.candidate]);
 useEffect(()=>{
  if(!c.candidate||c.candidate.basis===s.version)return;
  const current=new Set(currentSources(s.sources).map(source=>source.id)),standard=activePresalesStandard(s).id;
  // 仅追加资料且旧依据仍为当前来源时推进工作基准，不改正文、出处或标准。
  if(previous.current.savedId===saved?.id&&previous.current.draft===draft&&c.candidate.documents.every(doc=>doc.sourceIds.includes(standard)&&doc.sourceIds.every(id=>current.has(id))))c.setCandidate({...c.candidate,basis:s.version});
 },[s.version]);
 useEffect(()=>{
  if(previous.current.epoch!==c.candidateEpoch&&previous.current.draft&&draft&&previous.current.draft.content!==draft.content)setComparison({before:previous.current.draft,candidate:previous.current.candidate});
  previous.current={epoch:c.candidateEpoch,draft,candidate:c.candidate,savedId:saved?.id};
 },[c.candidateEpoch,draft,c.candidate]);
 function update(key:'title'|'content',value:string){
  if(!draft)return;
  const editable:Draft={kind:draft.kind,title:draft.title,content:draft.content,sourceIds:draft.sourceIds,...(draft.sourceBindings!==undefined?{sourceBindings:draft.sourceBindings}:{})};
  const next=key==='content'?documentAI.draft('draft-initial',editable,value):{...editable,title:value};
  const base=c.candidate??{opportunityId:s.opportunityId,basis:s.version,purpose:'customer' as const,documents:[editable],questions:[]};
  c.setCandidate({...base,documents:base.documents.map(d=>d.kind==='initial'?next:d)});
 }
 async function save():Promise<Artifact|undefined>{
  if(!c.candidate||!changed)return saved;
  const result=await c.save({type:'adopt',candidate:c.candidate});
  return result?.artifacts.filter(d=>d.kind==='initial').at(-1);
 }
 async function exportPdf(){setPdf(null);const historical=panel===null?versions.find(d=>d.id===historyId):undefined;const doc=historical??(changed?await save():saved);if(doc)setPdf(doc);}
 const selected=versions.find(d=>d.id===historyId);
 const viewingHistory=!!selected&&panel===null;
 const used=new Set(draft?.sourceIds??[]);
 const usedMaterials=materialCatalog(s.sources,[...used],activePresalesStandard(s).id).filter(group=>group.usedSourceIds.length);
 return <div className="proposal-workspace">
  <header className="proposal-docbar">
   <span className="proposal-docname">{viewingHistory?selected!.title:draft?.title??'售前方案'}</span>
   <span className="proposal-docstate" role="status">{viewingHistory?`历史第 ${versions.findIndex(v=>v.id===selected!.id)+1} 版 · 只读`:comparison?'AI 修订待审阅':changed?'未保存修改':`已保存第 ${versions.length} 版`}</span>
   <div className="proposal-actions">
    {draft&&<Action aria-label="章节目录" onClick={()=>setOutline(!outline)}>☷</Action>}
    {viewingHistory?<Action retire onClick={()=>setHistoryId('')}>返回当前方案</Action>:<Action className="primary" disabled={c.busy||!changed||!!comparison||!draft?.title.trim()||!draft?.content.trim()||c.candidate?.basis!==s.version} onClick={()=>{void save();}}>保存版本</Action>}
    {draft&&<Action disabled={c.busy||!!comparison||!!c.pending||(!viewingHistory&&changed&&c.candidate?.basis!==s.version)} onClick={()=>{void exportPdf();}}>{viewingHistory?`导出第 ${versions.findIndex(v=>v.id===selected!.id)+1} 版 PDF`:changed?'保存并导出 PDF':'导出 PDF'}</Action>}
   </div>
  </header>
  {outline&&draft&&<nav className="proposal-outline" aria-label="章节目录">{[...(viewingHistory?selected!.content:draft.content).matchAll(/^#{1,3}\s+(.+)$/gm)].map((match,index)=><span key={index}>{match[1]}</span>)}</nav>}
  {c.fault&&<p className="proposal-notice error" role="alert">{c.fault}</p>}
  {c.pending&&<div className="proposal-notice" role="status">保存结果尚未确认，当前修改已保留。<Action disabled={c.busy} onClick={()=>{void c.retry();}}>重试原保存</Action><Action disabled={c.busy} onClick={c.cancelRetry}>取消重试</Action></div>}
  {switching&&<section className="proposal-notice" aria-label="切换商机"><p>{changed?'当前修改尚未保存。保存版本后再切换，或明确放弃本地修改。':'切换后将打开所选商机自己的资料和方案。'}</p><div className="actions">{changed&&<Action disabled={c.busy||!!comparison} onClick={async()=>{if(await save())setTimeout(()=>c.select(''),0);}}>保存后切换</Action>}<Action retire disabled={c.busy} onClick={()=>c.select('')}>{changed?'放弃修改并选择商机':'选择其他商机'}</Action><Action retire onClick={()=>setSwitching(false)}>继续当前方案</Action></div></section>}
  {changed&&c.candidate?.basis!==s.version&&<p className="proposal-notice" role="alert">资料版本已变化，当前修改保留。请先核对新来源，不能直接保存旧依据的稿件。</p>}
  {pdf&&<section className="proposal-export" hidden={panel!==null} aria-label="导出当前保存版本"><div className="row"><strong>{pdf.title} · PDF</strong><Action retire onClick={()=>setPdf(null)}>关闭导出</Action></div><DocumentPdf key={pdf.id} opportunityId={s.opportunityId} artifactId={pdf.id} unsaved={false} autoCreate/></section>}
  <div className="proposal-body">
   <div hidden={!!selected} className="proposal-paper-area">
    {draft?<article className="proposal-paper">
     <div className="proposal-title"><ProposalTitle value={draft.title} onChange={value=>update('title',value)} disabled={c.busy||!!comparison}/></div>
     {comparison?<section className="proposal-revision" aria-label="审阅本次修改"><div className="row"><strong>查看本次修改</strong><div className="actions"><Action retire disabled={c.busy} onClick={()=>{c.setCandidate(comparison.candidate);setComparison(null);}}>放弃本次修改</Action><Action retire className="primary" disabled={c.busy} onClick={()=>setComparison(null)}>应用到工作稿</Action></div></div><DocumentDiff before={comparison.before.content} after={draft.content} onRework={canDiscuss?async excerpt=>request(`请继续调整这处内容，保留其他修改：\n${excerpt}`):undefined}/></section>:null}
     <div hidden={!!comparison}><DocumentWorkEditor collectAnnotations documentId="draft-initial" label="方案正文" value={draft.content} onChange={value=>update('content',value)} disabled={c.busy||!c.candidate} ai={documentAI} target={{type:'draft',kind:'initial'}}/></div>
     {!!c.candidate?.questions.length&&<section className="proposal-questions"><h2>需要判断</h2><ul>{c.candidate.questions.map(q=><li key={q}>{q}</li>)}</ul></section>}
    </article>:null}
   </div>
   {selected&&<section className="proposal-paper-area"><article className="proposal-paper"><h1>{selected.title}</h1>{saved&&selected.id!==saved.id?<details><summary>与最新保存版对比</summary><DocumentDiff before={selected.content} after={saved.content}/></details>:null}<DocumentReader content={selected.content} report/></article></section>}
  </div>
  {draft&&!viewingHistory&&<footer className="proposal-editor-hint"><span>点击正文可编辑 · 选中文字添加批注</span><span>{changed?'工作稿尚未保存':'已保存版本'}</span></footer>}
 </div>;
}


export function PresalesSupportPanel({c,panel,onClose,onHistorySelect,onAddFiles,preparedMaterials=[],onClarify}:{c:DeliveryController;panel:PresalesPanel;onClose:()=>void;onHistorySelect:(id:string)=>void;onAddFiles:()=>void;preparedMaterials?:PreparedMaterial[];onClarify?:(item:PreparedMaterial,role:'auto'|'company'|'customer'|'standard'|'internal')=>Promise<void>}){
 const versions=c.data!.artifacts.filter(doc=>doc.kind==='initial'),draft=c.candidate?.documents.find(doc=>doc.kind==='initial')??versions.at(-1);
 return <section className="proposal-workspace proposal-support" hidden={!panel}>
  <header className="proposal-support-header"><strong>{panel==='history'?'方案版本':panel==='standard'?'编写标准':'本次资料'}</strong><Action aria-label="返回方案" onClick={onClose}>关闭</Action></header>
  <div className="proposal-support-scroll"><div hidden={panel==='history'}><PresalesMaterials section={panel==='standard'?'standard':'sources'} c={c} usedSourceIds={draft?.sourceIds??[]} onAddFiles={onAddFiles} preparedMaterials={preparedMaterials} onClarify={onClarify}/></div>
   <div hidden={panel!=='history'}>{versions.length?<div className="proposal-history">{[...versions].reverse().map((doc,index)=><Action key={doc.id} onClick={()=>onHistorySelect(doc.id)}><strong>第 {versions.length-index} 版 · {doc.title}</strong><span>{new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date(doc.createdAt))}</span></Action>)}</div>:<p>保存方案后，可在这里回查每个版本。</p>}</div>
  </div>
 </section>;
}
