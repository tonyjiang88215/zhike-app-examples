import {kv} from '@77-zhike/app-sdk/server';
import {check,id,object,integer,list,text} from '../domain/validation.js';
import {checkSuggestion,digest,type DeliveryStore} from './store.js';
import type {ArtifactWorkingChange} from '@77-zhike/app-sdk/ui';
import {platform} from './platform.js';

export interface FileEntry {fileId:string;path:string;kind:'document'|'diagram'|'image'|'pdf';revision:string;resources:{sourcePath:string;fileId:string;revision:string}[]}
export interface Workspace {workspaceId:string;title:string;revision:number;canWrite:boolean;entries:FileEntry[];directories:string[]}
function roots(opportunityId:string){return `/objects/opportunities/records/${id(opportunityId)}/artifact-workspaces`;}
function root(workspaceId:string){return `/artifact-workspaces/${id(workspaceId)}`;}
export async function openArtifactWorkspace(store:DeliveryStore,value:unknown):Promise<Workspace>{
 const opportunityId=id(value),state=await store.load(opportunityId);check(state,'当前业务不可读取。');
 const page=await platform.request<{items:{workspaceId:string}[]}>(roots(opportunityId));
 if(page.items.length){try{return await platform.request<Workspace>(root(page.items[0]!.workspaceId));}catch(error){if(!(error&&typeof error==='object'&&'status' in error&&error.status===404))throw error;}}
 return platform.request(roots(opportunityId),'POST',{title:state.name,operationId:`presales-work-${opportunityId}`});
}
export async function requireArtifactWorkspace(opportunityId:string,workspaceId:string):Promise<Workspace>{
 // 业务关联由平台验证，不把App KV或浏览器传入的ID当作授权。
 let offset=0;
 while(offset<1000){const page=await platform.request<{items:{workspaceId:string}[]}>(roots(opportunityId)+`?limit=100&offset=${offset}`);
  if(page.items.some(row=>row.workspaceId===workspaceId))return platform.request(root(workspaceId));
  if(page.items.length<100)break;offset+=100;
 }
 throw new Error('此产物目录不属于当前可读取业务。');
}
export async function requireArtifactFile(opportunityId:string,target:import('@77-zhike/app-sdk/ui').ArtifactFileTarget){
 const workspace=await requireArtifactWorkspace(opportunityId,id(target.workspaceId));
 check(workspace.canWrite,'当前目录为只读，不能请求修改。');
 const file=workspace.entries.find(entry=>entry.fileId===id(target.fileId));
 check(file&&['document','diagram'].includes(file.kind)&&file.revision===id(target.fileRevision),'文件已变化或不是可编辑文档，请重新选择。');
 return file;
}
export async function importArtifactWorkspace(store:DeliveryStore,value:unknown):Promise<Workspace>{
 const input=object(value,['opportunityId','workspaceId','artifactId']),opportunityId=id(input.opportunityId),workspaceId=id(input.workspaceId);
 const state=await store.load(opportunityId);check(state,'当前业务不可读取。');
 const doc=state.artifacts.find(row=>row.id===id(input.artifactId));check(doc,'旧方案版本不存在。');
 const workspace=await requireArtifactWorkspace(opportunityId,workspaceId);check(workspace.canWrite,'当前目录为只读。');
 const key=`workspace-import:${workspaceId}:${doc.id}`;
 let raw=await kv.get(key);
 if(!raw){
  const name=doc.title.normalize('NFC').replace(/[\\/%?#:\u0000-\u001f\u007f]/g,' ').trim().slice(0,180)||'售前方案';
  let path=`${name}.md`,index=2;while(workspace.entries.some(row=>row.path===path))path=`${name}-${index++}.md`;
  raw=JSON.stringify({revision:workspace.revision,request:{operationId:`import-${doc.id}`,changes:[{operation:'write',path,kind:'document',content:doc.content}]}});
  await kv.set(key,raw);
 }
 const intent=JSON.parse(raw) as {revision:number;request:unknown};
 try{await platform.request(root(workspaceId),'PATCH',intent.request,undefined,intent.revision);}
 catch(error){if(error&&typeof error==='object'&&'status' in error&&error.status===412)await kv.delete(key);throw error;}
 return platform.request(root(workspaceId));
}
export async function stageWorkspaceCandidate(store:DeliveryStore,value:unknown):Promise<{workspace:Workspace;initialDraft:ArtifactWorkingChange}>{
 const input=object(value,['opportunityId','workspaceId','candidate']),opportunityId=id(input.opportunityId),workspaceId=id(input.workspaceId);
 const state=await store.load(opportunityId);check(state,'业务不可读取。');await store.assertFreshSources(state);
 const candidate=checkSuggestion(state,input.candidate),doc=candidate.documents.find(row=>row.kind==='initial');check(doc,'本轮没有方案候选。');
 const current=await requireArtifactWorkspace(opportunityId,workspaceId);check(current.canWrite,'当前目录为只读。');
 const hash=await digest(JSON.stringify(candidate));const name=doc.title.normalize('NFC').replace(/[\\/%?#:\u0000-\u001f\u007f]/g,' ').trim().slice(0,180)||'售前方案';let path=`${name}.md`,index=2;while(current.entries.some(row=>row.path===path))path=`${name}-${index++}.md`;const before='\n';
 const key=`workspace-proposal:${workspaceId}:${hash}`;let raw=await kv.get(key);const replaying=!!raw;
 if(!raw){raw=JSON.stringify({revision:current.revision,request:{operationId:`proposal-${hash}`,changes:[{operation:'write',path,kind:'document',content:before}]}});await kv.set(key,raw);}
 const intent=JSON.parse(raw) as {revision:number;request:{changes:{path:string}[]}};path=intent.request.changes[0]!.path;
 let saved:Workspace;
 try{saved=await platform.request(root(workspaceId),'PATCH',intent.request,undefined,intent.revision);}
 catch(error){if(error&&typeof error==='object'&&'status' in error&&error.status===412)await kv.delete(key);throw error;}
 const file=saved.entries.find(entry=>entry.path===path);check(file,'本次方案文件未准备好。');
 const present=current.entries.find(entry=>entry.fileId===file.fileId);check(!replaying||present?.revision===file.revision,'该候选已采用或原文件已有修改，请查看当前文件；新工作请在对话中重新交代。');
 const target={workspaceId,workspaceRevision:saved.revision,fileId:file.fileId,fileRevision:file.revision};
 return {workspace:saved,initialDraft:{target,value:doc.content}};
}

/** 仅解析获权目录内明确选中的保存版；定位和客户端标签均不授予读取资格。 */
export async function prepareWorkspaceFileReferences(value:unknown){
 const input=object(value,['opportunityId','references']),opportunityId=id(input.opportunityId);
 const references=list(input.references,10),rootsSeen=new Set<string>();
 const result=[];
 for(const raw of references){
  const ref=object(raw,['id','type','label','value']);check(ref.type==='artifact_file','不是目录文件引用。');
  const locator=object(ref.value,['target']),rawTarget=object(locator.target,['workspaceId','workspaceRevision','fileId','fileRevision']);
  const target={workspaceId:id(rawTarget.workspaceId),workspaceRevision:integer(rawTarget.workspaceRevision,'目录版本',1,Number.MAX_SAFE_INTEGER),fileId:id(rawTarget.fileId),fileRevision:id(rawTarget.fileRevision)};
  if(!rootsSeen.has(target.workspaceId)){await requireArtifactWorkspace(opportunityId,target.workspaceId);rootsSeen.add(target.workspaceId);}
  const {file}=await platform.request<{file:FileEntry}>(`${root(target.workspaceId)}/files/${target.fileId}?revision=${target.workspaceRevision}`);
  check(file.fileId===target.fileId&&file.revision===target.fileRevision,'文件版本不匹配，请重新选择。');
  check(JSON.stringify(locator)===JSON.stringify({target:rawTarget}),'文件引用格式不正确。');
  result.push({id:text(ref.id,'引用标识',200),type:'artifact_file' as const,label:file.path.slice(-200),value:{target},revision:file.revision,snapshot:{path:file.path,kind:file.kind,workspaceRevision:target.workspaceRevision}});
 }
 return result;
}
