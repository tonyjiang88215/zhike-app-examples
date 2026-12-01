import {kv,getCurrentUser} from '@77-zhike/app-sdk/server';
import type {ArtifactFileTarget} from '@77-zhike/app-sdk/ui';
import {check,id,integer,object} from '../domain/validation.js';
import {digest} from './store.js';
import {platform} from './platform.js';
import {requireArtifactWorkspace,type Workspace} from './artifact-workspace.js';

interface Job {jobId:string;status:string;output:{documentRef:string;fileName:string}|null;error:{code:string}|null}
interface Intent {target:ArtifactFileTarget;attempt?:number;jobId?:string;uploadId?:string;commit?:{revision:number;request:unknown;path:string};fileId?:string}
export async function artifactPdf(value:unknown,create=false){
 const input=object(value,['opportunityId','target']),raw=object(input.target,['workspaceId','workspaceRevision','fileId','fileRevision']);
 const target:ArtifactFileTarget={workspaceId:id(raw.workspaceId),workspaceRevision:integer(raw.workspaceRevision,'目录版本',1),fileId:id(raw.fileId),fileRevision:id(raw.fileRevision)};
 const opportunityId=id(input.opportunityId),workspace=await requireArtifactWorkspace(opportunityId,target.workspaceId);
 check(workspace.canWrite,'当前目录为只读，不能将PDF加入目录。');
 const root=`/artifact-workspaces/${target.workspaceId}`,fileRoot=`${root}/files/${target.fileId}`;
 const frozen=await platform.request<Workspace>(`${root}?revision=${target.workspaceRevision}`),source=frozen.entries.find(row=>row.fileId===target.fileId);
 check(source&&source.revision===target.fileRevision&&['document','diagram'].includes(source.kind),'导出目标与保存版本不一致。');
 const fingerprint=await digest(JSON.stringify({target,path:source.path,member:getCurrentUser().workspaceMemberId})),key=`artifact-pdf:${fingerprint}`;
 let saved=await kv.get(key),intent:Intent=saved?JSON.parse(saved):{target};
 if(!saved){if(!create)return null;await kv.set(key,JSON.stringify(intent));}
 if(!intent.jobId){
  const job=await platform.request<Job>(`${fileRoot}/pdf`,'POST',{revision:intent.target.workspaceRevision},`afw-pdf-${fingerprint}-${intent.attempt??0}`);
  intent={...intent,jobId:id(job.jobId)};await kv.set(key,JSON.stringify(intent));
 }
 const job=await platform.request<Job>(`/document-jobs/${id(intent.jobId)}`);
 check(job.jobId===intent.jobId,'PDF任务定位不一致。');
 if(create&&['failed','cancelled'].includes(job.status)){await kv.set(key,JSON.stringify({target,attempt:(intent.attempt??0)+1}));return artifactPdf(value,true);}
 if(job.status!=='succeeded')return {job,workspace:null,fileId:null};
 check(job.output?.documentRef===job.jobId,'PDF交付文件不完整。');
 check(workspace.canWrite,'当前目录为只读，不能将PDF加入目录。');
 if(!intent.fileId){
  if(!intent.uploadId){
   const data=await platform.readBytes(`/document-jobs/${job.jobId}/content`,8*1024*1024);
   check(new TextDecoder().decode(data.slice(0,5))==='%PDF-','生成结果不是PDF。');
   const form=new FormData();form.append('file',new Blob([data as Uint8Array<ArrayBuffer>],{type:'application/pdf'}),job.output.fileName);
   const uploaded=await platform.request<{uploadId:string}>(`${root}/uploads?operationId=pdf-${job.jobId}`,'POST',form);
   intent={...intent,uploadId:id(uploaded.uploadId)};await kv.set(key,JSON.stringify(intent));
  }
  if(!intent.commit){
   const latest=await requireArtifactWorkspace(opportunityId,target.workspaceId),name=source.path.split('/').at(-1)!.replace(/\.[^.]+$/,'');let path=`exports/${name}-版本${target.workspaceRevision}.pdf`,index=2;
   while(latest.entries.some(row=>row.path===path))path=`exports/${name}-版本${target.workspaceRevision}-${index++}.pdf`;
   intent={...intent,commit:{revision:latest.revision,path,request:{operationId:`pdf-${job.jobId}`,changes:[{operation:'write',path,kind:'pdf',uploadId:intent.uploadId}]}}};await kv.set(key,JSON.stringify(intent));
  }
  let published:Workspace;
  const commit=intent.commit!;
  try{published=await platform.request(root,'PATCH',commit.request,undefined,commit.revision);}
  catch(error){if(error&&typeof error==='object'&&'status' in error&&error.status===412){delete intent.commit;await kv.set(key,JSON.stringify(intent));}throw error;}
  const output=published.entries.find(row=>row.path===intent.commit!.path&&row.kind==='pdf');check(output,'PDF未加入产物目录。');
  intent={...intent,fileId:output.fileId};await kv.set(key,JSON.stringify(intent));
 }
 const current=await requireArtifactWorkspace(opportunityId,target.workspaceId);
 check(current.entries.some(row=>row.fileId===intent.fileId&&row.kind==='pdf'),'PDF已移出当前目录，请从历史版本读取。');
 return {job,workspace:current,fileId:intent.fileId};
}
