import { useCallback, useEffect, useRef, useState } from 'react';
import { getCurrentUser } from '@77-zhike/app-sdk/client';
import type { Candidate, Command, DeliveryCase, Purpose } from '../domain/types.js';
import { call, message } from './api.js';
import type {PreflightReview} from '../domain/preflight.js';
import type {CaptureRequest,CaptureResult} from '../server/customer-sources.js';
import {isPresales} from '../domain/presales.js';
import {currentSources} from '../domain/record-sources.js';
interface SaveRequest {opportunityId:string;basis:number;operationId:string;command:Command}
export function useDelivery(initialId:string) {
  const [targetId,setTargetId]=useState(initialId),[data,setData]=useState<DeliveryCase|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[fault,setFault]=useState(''),[notice,setNotice]=useState('');
  const [candidate,setCandidate]=useState<Candidate|null>(null),[candidateEpoch,setCandidateEpoch]=useState(0),[pending,setPending]=useState<SaveRequest|null>(null);
  const [review,setReview]=useState<PreflightReview|null>(null),reviewedText=useRef('');
  const currentCandidate=useRef(candidate);currentCandidate.current=candidate;
  const [available,setAvailable]=useState(false);
  const busyRef=useRef(false),generation=useRef(0),member=getCurrentUser();
  const reload=useCallback(async()=>{
    const revision=++generation.current;setLoading(true);setFault('');setData(null);setAvailable(false);
    try{const value=await call<DeliveryCase|null>('load',targetId);if(revision===generation.current){setData(value);setAvailable(true);}}
    catch(error){if(revision===generation.current)setFault(message(error));}
    finally{if(revision===generation.current)setLoading(false);}
  },[targetId]);
  useEffect(()=>{setPending(null);setNotice('');setCandidate(null);setAvailable(false);if(targetId)void reload();else{++generation.current;setData(null);}},[targetId,reload]);
  async function run<T>(work:()=>Promise<T>):Promise<T|undefined> {
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setFault('');setNotice('');
    try{return await work();}catch(error){setFault(message(error));return undefined;}finally{busyRef.current=false;setBusy(false);}
  }
  async function execute(request:SaveRequest) {
    const result=await call<DeliveryCase>('save',request);setData(result);setPending(null);setNotice(`已保存第 ${result.version} 版，可刷新回查。`);if(request.command.type==='adopt')setCandidate(null);return result;
  }
  async function save(command:Command) {
    if(!available){setFault('尚未完成商机授权读取，请先刷新。');return;}
    if(pending){setFault('上次保存尚未确认，请先重试原保存或取消重试，再提交新内容。');return;}
    const request={opportunityId:targetId,basis:data?.version ?? 0,operationId:`save-${Date.now()}-${Math.random().toString(36).slice(2)}`,command};
    return run(async()=>{setPending(request);return execute(request);});
  }
  function acceptSources(value:DeliveryCase) {
    const unchanged=data&&(['requirements','artifacts','quotes','commitment','receivedAt','answers','results','acceptance','serviceOwnerId','serviceHandover'] as const).every(k=>JSON.stringify(data[k])===JSON.stringify(value[k]));
    if(data&&isPresales(data)&&!unchanged&&value.version!==data.version){setData(value);setReview(null);reviewedText.current='';setAvailable(true);setNotice(candidate?'来源已更新，候选仍基于原版本，请按新资料继续修订。':'资料已保存，本轮方案将使用更新后的来源。');return;}
    if(unchanged&&value.version!==data.version){
      const latest=currentSources(value.sources);
      setCandidate(old=>old?{...old,basis:value.version,documents:old.documents.map(d=>({...d,sourceIds:[...new Set(d.sourceIds.map(key=>{const ref=data.sources.find(s=>s.id===key)?.recordSource;return ref?latest.find(s=>s.recordSource?.kind===ref.kind&&s.recordSource.recordId===ref.recordId)?.id??key:key;}))]}))}:null);
      setReview(null);reviewedText.current='';
    }
    setData(value);setAvailable(true);setNotice(isPresales(value)?'已读取本商机的可用资料。':'资料已关联到文书来源。已有正文与业务确认保持，下一轮按新资料核对。');
  }
  async function captureSource(request:CaptureRequest) {return run(async()=>{const result=await call<CaptureResult>('customer-source',request);if(result.status==='saved'){acceptSources(result.state);setNotice('已保存到本商机笔记，并关联为文书来源。');}return result;});}
  async function useRecordSource(kind:'notes'|'activities',recordId:string) {return run(async()=>{const value=await call<DeliveryCase>('use-record-source',{opportunityId:targetId,kind,recordId});acceptSources(value);return value;});}
  async function pickup(expected?:string) {return run(async()=>{const value=await call<{candidate:Candidate|null;review:PreflightReview|null}>('reviewed-candidate',targetId);if(expected!==undefined&&expected!==JSON.stringify(currentCandidate.current))throw new Error('AI 工作期间你又校订了当前稿，已保留这些修改。新候选仍在服务端，请处理当前校订后再主动取回。');setCandidate(value.candidate);setReview(value.review);reviewedText.current=JSON.stringify(value.candidate);setCandidateEpoch(v=>v+1);if(!value.candidate)setNotice('当前没有待审阅成果。可以在工作会话中交代任务，完成后成果会自动出现。');return !!value.candidate;});}
  return {targetId,select:(id:string)=>{if(!busyRef.current && id!==targetId){setData(null);setCandidate(null);setReview(null);setPending(null);setAvailable(false);setTargetId(id);setFault('');}},data,loading,available,busy,fault,notice,member,candidate,candidateEpoch,setCandidate,review,reviewChanged:JSON.stringify(candidate)!==reviewedText.current,pending,run,save,pickup,reload,
    acceptSources,captureSource,useRecordSource,retry:()=>pending?run(()=>execute(pending)):Promise.resolve(),cancelRetry:()=>{setPending(null);setFault('');setNotice('已取消原保存重试。请刷新核对当前版本后再提交。');}};
}
export type DeliveryController=ReturnType<typeof useDelivery>;
