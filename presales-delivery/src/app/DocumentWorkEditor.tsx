import {DocumentEditor} from '@77-zhike/app-sdk/ui';
import {useState} from 'react';
import type {DocumentAIController,DocumentTarget} from './useDocumentAI.js';
import {documentLabels} from '../domain/business-pack.js';
import type {DocumentEditReport} from '../server/document-edit.js';
export function DocumentWorkEditor({documentId,label,value,onChange,disabled,ai,target,collectAnnotations=false}:{documentId:string;label:string;value:string;onChange:(value:string)=>void;disabled:boolean;ai:DocumentAIController;target:DocumentTarget;collectAnnotations?:boolean}) {
 const [reviewed,setReviewed]=useState<{value:string;report:DocumentEditReport}|null>(null);
 ai.observe(documentId,value);
 const report=reviewed?.value===value?reviewed.report:null;
 const decisions=report?.decisions.filter(d=>!report.inlineDecisionQuestions?.includes(d.question))??[];
 return <div className="document-work-editor">
  <DocumentEditor annotationMode={collectAnnotations?'conversation':undefined} annotations={collectAnnotations?ai.annotations(documentId):undefined} aiRequest={ai.requests[documentId]} onRemoveAnnotation={event=>ai.removeAnnotation(event)} documentId={documentId} label={label} value={value} disabled={disabled} onChange={event=>{if(event.origin==='ai')ai.adopted(documentId);ai.observe(documentId,event.value);const latest=ai.reports[documentId];setReviewed(event.origin==='ai'&&latest?{value:event.value,report:latest}:null);onChange(event.value);}} onAIRequest={request=>ai.request(request,target)} onAICancel={event=>ai.cancel(event)} onAddToConversation={context=>ai.addToConversation(context,target)} aiResponse={ai.responses[documentId]}/>
  {report&&<><p className="muted">采用只更新当前工作稿；保存后才形成正式修订版。</p>{!!decisions.length&&<div className="open-questions"><h3>需要你判断</h3><ul>{decisions.map((d,i)=><li key={i}>{d.question}</li>)}</ul></div>}
   <details className="preflight-summary"><summary>本轮 AI 核对与关联影响</summary><p className="muted">记录对应这次 AI 候选，后续手工调整不在本轮核对范围内；关联稿未被自动修改。</p>{report.impacts.map(i=><p key={i.kind}><strong>{documentLabels[i.kind]}</strong>：{i.note}</p>)}{report.checks.map(check=><p key={check.topic}>{check.note}</p>)}</details></>}
 </div>;
}
