import {useEffect,useMemo,useRef,useState} from 'react';
import type {DocumentAIRequest,DocumentAIResponse,DocumentDraftAnnotation,DocumentAICancel,DocumentConversationContext,ConversationReference,PreparedConversationReference,ConversationController,ToolCallEvent,TurnStartedEvent,TurnFinishedEvent} from '@77-zhike/app-sdk/ui';
import {DocumentRequestLifecycle,assertDocumentAIResponse,assertDocumentConversationContext} from '@77-zhike/app-sdk/ui';
import type {JsonValue} from '@77-zhike/app-sdk';
import {retainSourceBindings} from '../domain/source-bindings.js';
import type {Draft} from '../domain/types.js';
import type {DocumentKind} from '../domain/types.js';
import type {DocumentEditReport} from '../server/document-edit.js';
import type {DeliveryController} from './useDelivery.js';
import {call,message} from './api.js';
export type DocumentTarget={type:'artifact';artifactId:string}|{type:'draft';kind:DocumentKind}|({type:'workspace'}&import('@77-zhike/app-sdk/ui').ArtifactFileTarget);
interface Pending {request:DocumentAIRequest;prepared?:JsonValue;editId?:string;delivered:boolean;cancelled:boolean;/** 已接收工具结果，核对报告仍在回传。 */receiving?:boolean;/** 已收到会话完成事件，等待报告交付后清理。 */finished?:boolean;sent?:boolean;preparedUsed?:boolean;turnId?:string;executionId?:string;staged?:{referenceId:string;basis:number;target:DocumentTarget;source:string}}
/** 只把同一 Conversation 的结构化结果交给发起它的编辑器，不解析聊天文本。 */
export function useDocumentAI(c:DeliveryController,chat:()=>ConversationController,showConversation:()=>void=()=>{}) {
 const pending=useMemo(()=>new DocumentRequestLifecycle<Pending>(c.targetId),[c.targetId]),mounted=useRef(true);
 const latestController=useRef(c);latestController.current=c;
 const working=useRef(new Map<string,string>());
 const [requests,setRequests]=useState<Record<string,DocumentAIRequest>>({});
 const [responses,setResponses]=useState<Record<string,DocumentAIResponse>>({}),[reports,setReports]=useState<Record<string,DocumentEditReport>>({});
 const respond=(row:Pending,response:DocumentAIResponse)=>{if(mounted.current&&!row.cancelled&&pending.current===row)setResponses(current=>({...current,[row.request.documentId]:response}));};
 const cancelRow=async(row:Pending)=>{row.cancelled=true;if(row.editId)await call('cancel-document-edit',{opportunityId:c.targetId,editId:row.editId});};
 useEffect(()=>{mounted.current=true;pending.activate();return()=>{mounted.current=false;const row=pending.current;if(row)void cancelRow(row).catch(()=>{});pending.dispose();};},[pending]);
 return {
  responses,reports,requests,
  adopted:(documentId:string)=>{setRequests(current=>{const next={...current};delete next[documentId];return next;});},
  annotations:(documentId:string):DocumentDraftAnnotation[]=>(chat()?.state.references??[]).flatMap(ref=>{const meta=ref.value.context as Record<string,JsonValue>|undefined;return ref.type==='annotation'&&meta?.scenario==='document-annotation'&&meta.documentId===documentId?[{id:ref.id,ordinal:Number(meta.ordinal),requestId:String(meta.requestId),anchor:String(meta.anchor),text:String(ref.value.text),comment:String(ref.value.comment)}]:[];}),
  removeAnnotation:async(event:DocumentAICancel)=>{await chat().composer.removeReference(`doc-annotation-${event.requestId}`);},
  draft:(documentId:string,original:Draft,content:string):Draft=>{const source=reports[documentId]?.sourceDraft;return source?.content===content?{...original,content,sourceIds:source.sourceIds,sourceBindings:source.sourceBindings}:retainSourceBindings(original,content);},
  observe:(documentId:string,value:string)=>{working.current.set(documentId,value);},
  async addToConversation(context:DocumentConversationContext,target:DocumentTarget){
   assertDocumentConversationContext(context);
   if(c.busy||!chat().state.canSend)throw new Error('请等待当前会话结束，要求已保留。');
   if(pending.current?.sent&&!pending.current.delivered&&!pending.current.cancelled)throw new Error('请先结束本轮文档处理。');
   if(context.annotationAnchor){
    const referenceId=`doc-annotation-${context.requestId}`;
    const existing=chat().state.references?.find(ref=>ref.id===referenceId),meta=existing?.value.context as Record<string,JsonValue>|undefined;
    await chat().composer.addReference({id:referenceId,type:'annotation',label:context.label,value:{text:context.content,comment:context.instruction,context:{scenario:'document-annotation',opportunityId:c.targetId,documentId:context.documentId,requestId:context.requestId,anchor:context.annotationAnchor,basis:meta?.basis??c.data!.version,target:target as unknown as JsonValue}}});showConversation();return;
   }
   if(working.current.get(context.documentId)!==context.context)throw new Error('工作稿已变化，请从当前稿重新加入对话。');
   const {label,status,...request}=context,referenceId=`document-context-${c.targetId}`;
   const row:Pending={request,delivered:false,cancelled:false,staged:{referenceId,basis:c.data!.version,target,source:context.context}};
   const before=pending.current,controller=chat();pending.current=row;
   try{
    await controller.composer.addReference({id:referenceId,type:'annotation',label:label+(status==='candidate'?' · 未采用候选':''),value:{text:request.content.slice(0,1200)||label,comment:request.instruction,context:{scenario:'document-editor',opportunityId:c.targetId,documentId:request.documentId,requestId:request.requestId,basis:c.data!.version}}});
    if(row.cancelled||!mounted.current||pending.current!==row)throw new Error('文档已切换，本次引用未继续处理。');
    if(before)await cancelRow(before);showConversation();
   }catch(error){row.cancelled=true;if(pending.current===row)pending.current=before?.cancelled?null:before;throw error;}
  },
  async prepareConversation(text:string,references:ConversationReference[]):Promise<{context:JsonValue;references:PreparedConversationReference[]}|undefined>{
   const annotations=references.filter(ref=>ref.type==='annotation'&&(ref.value.context as Record<string,JsonValue>|undefined)?.scenario==='document-annotation');
   if(annotations.length){
    if(annotations.length!==references.length)throw new Error('请先处理本轮批注，再发送其他工作稿引用；附件仍可一并补充。');
    const meta=annotations[0]!.value.context as Record<string,JsonValue>,documentId=String(meta.documentId),source=working.current.get(documentId);
    if(!source)throw new Error('请先打开批注所属工作稿。');
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),byte=>byte.toString(16).padStart(2,'0')).join('');
    const selections=annotations.map(ref=>{const m=ref.value.context as Record<string,JsonValue>,anchor=JSON.parse(String(m.anchor));if(m.opportunityId!==c.targetId||m.documentId!==documentId||anchor.sha256!==sha)throw new Error('批注选文或业务资料已变化，意见仍保留，请重新选择后发送。');return {id:ref.id,text:String(ref.value.text),instruction:String(ref.value.comment),anchor:String(m.anchor)};});
    const sorted=selections.map(row=>JSON.parse(row.anchor)).sort((a,b)=>a.from-b.from);if(sorted.some((row,index)=>index>0&&row.from<sorted[index-1]!.to))throw new Error('批注选区有重叠，请合并意见后重新选择。');
    const request:DocumentAIRequest={requestId:`document-${crypto.randomUUID()}`,documentId,scope:'document',operation:'replace',format:'markdown',instruction:text.slice(0,2000)||'按每条批注处理选文，保留其余正文。',content:source,context:source,annotations:selections};
    const row:Pending={request,delivered:false,cancelled:false};pending.current=row;
    const prepared=await call<{editId:string}&Record<string,JsonValue>>('begin-document-edit',{opportunityId:c.targetId,basis:c.data!.version,target:meta.target,...((meta.target as Record<string,JsonValue>).type==='draft'?{candidate:c.candidate}:{}),request});
    if(pending.current!==row||!mounted.current||working.current.get(documentId)!==source){await call('cancel-document-edit',{opportunityId:c.targetId,editId:prepared.editId});throw new Error('批注原稿已变化，请重新发送。');}
    row.editId=prepared.editId;row.prepared=prepared;row.sent=true;row.preparedUsed=true;setRequests(current=>({...current,[documentId]:request}));
    return {context:{...prepared,entry:'conversation'},references:annotations.map(ref=>({...ref,revision:String(c.data!.version),snapshot:{scope:'annotation',status:'本轮选文与修改意见，不是客户事实。'}}))};
   }
   const reference=references.find(ref=>ref.type==='annotation'&&ref.value.context&&typeof ref.value.context==='object'&&!Array.isArray(ref.value.context)&&ref.value.context.scenario==='document-editor');
   if(!reference)return undefined;
   const row=pending.current,meta=reference.value.context as Record<string,JsonValue>;
   if(!row?.staged||row.cancelled||row.preparedUsed||reference.id!==row.staged.referenceId||meta.opportunityId!==c.targetId||meta.requestId!==row.request.requestId||meta.documentId!==row.request.documentId||meta.basis!==row.staged.basis||row.staged.basis!==c.data!.version||working.current.get(row.request.documentId)!==row.staged.source)throw new Error('引用的工作稿已变化，请从当前文档重新加入对话。');
   if(references.length!==1)throw new Error('本轮先处理当前文档引用；文档和图片可通过会话附件补充。');
   if(typeof reference.value.comment!=='string'||reference.value.comment.length>2000)throw new Error('文档意见过长，请在会话正文中补充。');
   const comment=reference.value.comment.trim();
   const instruction=[comment,text].filter(Boolean).join('\n');
   row.request={...row.request,instruction:instruction.length<=2000?instruction:comment||'结合本轮会话的完整消息及附件处理当前引用，以真人最新要求为准。'};
   const prepared=await call<{editId:string}&Record<string,JsonValue>>('begin-document-edit',{opportunityId:c.targetId,basis:row.staged.basis,target:row.staged.target,...(row.staged.target.type==='draft'?{candidate:c.candidate}:{}),request:row.request});
   if(row.cancelled||!mounted.current||pending.current!==row||working.current.get(row.request.documentId)!==row.staged.source||latestController.current.data?.version!==row.staged.basis){await call('cancel-document-edit',{opportunityId:c.targetId,editId:prepared.editId});throw new Error('本次引用已失效，请重新选择。');}
   row.editId=prepared.editId;row.prepared=prepared;row.sent=true;row.preparedUsed=true;
   if(row.staged.target.type==='workspace')setRequests(current=>({...current,[row.request.documentId]:row.request}));
   return {context:{...prepared,entry:'conversation'},references:[{...reference,revision:String(row.staged.basis),snapshot:{status:'用户引用的工作稿，不是客户事实；附件用于理解本轮要求，正式承诺仍需业务来源。',scope:row.request.scope,requestId:row.request.requestId,comment}}]};
  },
  prepare:(text:string)=>{const row=pending.current;if(!row||row.cancelled||!row.sent||row.preparedUsed||row.request.instruction!==text)return undefined;row.preparedUsed=true;return row.prepared;},
  start:(event:TurnStartedEvent)=>{if(!pending.current?.preparedUsed)return false;return pending.bindTurn(event);},
  async request(request:DocumentAIRequest,target:DocumentTarget) {
   if(c.busy)throw new Error('资料正在读取或保存，修改要求已保留，请稍后重试。');
   if(!chat().state.canSend)throw new Error(['running','preparing','stopping'].includes(chat().state.status)?'工作会话正在处理中。请等本轮结束，或先使用会话中的停止按钮。':'会话暂不可发送，请检查连接后重试。修改要求已保留。');
   if(pending.current&&!pending.current.delivered&&!pending.current.cancelled){if(!pending.current.staged||pending.current.sent)throw new Error('已有一份文档正在修改，请等待或停止本轮。');await chat().composer.removeReference(pending.current.staged.referenceId);await cancelRow(pending.current);}
   const row:Pending={request,delivered:false,cancelled:false};pending.current=row;
   try{
    const prepared=await call<{editId:string}&Record<string,JsonValue>>('begin-document-edit',{opportunityId:c.targetId,basis:c.data!.version,target,...(target.type==='draft'?{candidate:c.candidate}:{}),request});
    row.editId=prepared.editId;row.prepared=prepared;
    if(row.cancelled||!mounted.current||pending.current!==row){await cancelRow(row);return;}
    row.sent=true;await chat().send({text:request.instruction,references:[]});
   }catch(error){if(pending.current===row)pending.current=null;await cancelRow(row).catch(()=>{});throw error;}
  },
  async cancel(event:DocumentAICancel){const row=pending.current;if(row?.request.requestId===event.requestId&&row.request.documentId===event.documentId){const controller=chat();await cancelRow(row);if(row.staged&&!row.sent&&pending.current===row&&mounted.current)await controller.composer.removeReference(row.staged.referenceId);}},
  async tool(event:ToolCallEvent):Promise<boolean>{
   if(!['review-document-edit','submit-document-edit'].includes(event.tool.key))return false;
   const row=pending.current;if(!row||!pending.ownsTurn(event)||row.delivered||row.receiving||event.phase!=='succeeded'||event.tool.key!=='submit-document-edit')return true;
   const result=event.result;
   if(result&&typeof result==='object'&&!Array.isArray(result)&&result.status==='submitted'&&result.requestId===row.request.requestId&&result.editId===row.editId){
    row.receiving=true;
    try{const response=assertDocumentAIResponse({requestId:row.request.requestId,...(result.content!==undefined?{content:result.content}:{}),...(result.comments!==undefined?{comments:result.comments}:{}),...(result.replacements!==undefined?{replacements:result.replacements}:{})});
     const report=await call<DocumentEditReport>('document-edit-report',{opportunityId:c.targetId,editId:row.editId});
     if(!row.cancelled&&mounted.current&&pending.current===row){setReports(current=>({...current,[row.request.documentId]:report}));respond(row,response);row.delivered=true;}
    }catch(error){respond(row,{requestId:row.request.requestId,error:message(error).slice(0,500)});row.delivered=true;}
    finally{row.receiving=false;if(row.finished&&pending.current===row)pending.current=null;}
   }return true;
  },
  finish(event:TurnFinishedEvent):boolean {const row=pending.current;if(!row||!pending.matchesTurn(event))return false;
   // 完成事件可能先于核对报告RPC返回；已受理的结果须交给原编辑器后再清理本轮。
   if(row.receiving){row.finished=true;return true;}
   if(row.staged&&!row.delivered&&event.status==='completed'){void cancelRow(row).catch(()=>{});pending.current=null;return true;}
   if(!row.delivered&&!row.cancelled)respond(row,{requestId:row.request.requestId,error:event.status==='cancelled'?'本轮已停止，工作稿保持原样。':'本轮未完成文档复核，工作稿保持原样。可在文档内重试。'});
   pending.current=null;return true;
  }
 };
}
export type DocumentAIController=ReturnType<typeof useDocumentAI>;
