import type {Source} from './types.js';
import {currentSources} from './record-sources.js';

/** 仅从已有来源投影界面清单，不代表原附件已完整解析或用途已业务确认。 */
export interface MaterialGroup {
 id:string;title:string;origin:'attachment'|'crm'|'text'|'reference';sources:Source[];
 /** 当前工作稿明确关联的来源；未使用的历史CRM快照不展示。 */
 usedSourceIds:string[];staleSourceIds:string[];
}
export function materialCatalog(sources:readonly Source[],usedSourceIds:readonly string[],standardId?:string):MaterialGroup[]{
 const current=new Set(currentSources(sources).map(s=>s.id)),used=new Set(usedSourceIds),groups=new Map<string,MaterialGroup>();
 for(const source of sources){
  if(!current.has(source.id)&&!used.has(source.id))continue;
  if(source.kind==='method'&&!source.inputReference&&!source.materialReference&&source.id!==standardId&&!used.has(source.id))continue;
  const input=source.inputReference,record=source.recordSource,material=source.materialReference;
  const origin:MaterialGroup['origin']=input||material?'attachment':record?'crm':source.kind==='method'?'reference':'text';
  const identity=material?[material.preparationId,material.attachmentId,material.sha256,material.revisionId]:input?[input.conversationId,input.reference.attachmentId,input.reference.sha256,input.revisionId]:record?[record.kind,record.recordId]:[source.id];
  const key=JSON.stringify([origin,...identity]);
  let group=groups.get(key);
  if(!group){group={id:key,title:input||material?source.title.replace(/^文档：/,'').replace(/ · 片段\d+$/,''):source.title,origin,sources:[],usedSourceIds:[],staleSourceIds:[]};groups.set(key,group);}
  group.sources.push(source);
  if(used.has(source.id))group.usedSourceIds.push(source.id);
  if(!current.has(source.id))group.staleSourceIds.push(source.id);
 }
 return [...groups.values()];
}
