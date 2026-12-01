import {useEffect,useRef,useState} from 'react';
import type {ArtifactFileTarget} from '@77-zhike/app-sdk/ui';
import type {Workspace} from '../server/artifact-workspace.js';
import {call,message} from './api.js';
import {Action} from './controls.js';
interface Result {job:{status:string;error:{code:string}|null};workspace:Workspace|null;fileId:string|null}
export function WorkspacePdfStatus({opportunityId,target,onReady}:{opportunityId:string;target:ArtifactFileTarget;onReady:(workspace:Workspace,fileId:string)=>void}){
 const [status,setStatus]=useState('queued'),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),latest=useRef(onReady);latest.current=onReady;
 useEffect(()=>{let active=true;let timer:ReturnType<typeof setTimeout>;const poll=async()=>{
  try{const result=await call<Result>('artifact-pdf-status',{opportunityId,target});if(!active)return;setStatus(result.job.status);setError('');if(result.workspace&&result.fileId){latest.current(result.workspace,result.fileId);return;}if(['queued','running'].includes(result.job.status))timer=setTimeout(()=>setAttempt(value=>value+1),1500);else setError('PDF生成未完成，可保留文件后重新生成。');}
  catch(cause){if(active)setError(message(cause));}
 };void poll();return()=>{active=false;clearTimeout(timer);};},[opportunityId,target,attempt]);
 return <div className="compact-notice" role={error?'alert':'status'}>{error||(['queued','running'].includes(status)?'正在生成已保存版本的 PDF…':'PDF已加入产物目录。')}{error&&<Action onClick={async()=>{setError('');try{await call('artifact-pdf-create',{opportunityId,target});setStatus('queued');setAttempt(value=>value+1);}catch(cause){setError(message(cause));}}}>重试生成</Action>}</div>;
}
