import {useCallback,useEffect,useRef,useState} from 'react';
import type {PreparedDocumentInput} from '@77-zhike/app-sdk/ui';
import type {PreparedMaterial} from '../domain/prepared-materials.js';
import type {DeliveryCase} from '../domain/types.js';
import type {DeliveryController} from './useDelivery.js';
import {call,message} from './api.js';

export function usePreparedMaterials(c:DeliveryController,enabled:boolean){
 const [intake,setIntake]=useState<{key:string;fileId:string;name:string;message:string}[]>([]);
 const [items,setItems]=useState<PreparedMaterial[]>([]),[error,setError]=useState('');
 const [poll,setPoll]=useState(0);
 const [initialized,setInitialized]=useState(false),[preparing,setPreparing]=useState(false);
 const latest=useRef(c);latest.current=c;
 const preparationCount=useRef(0);
 const owner=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),inflight=useRef(false),refreshAgain=useRef(false);
 const refresh=useCallback(async()=>{
  if(!enabled)return;if(inflight.current){refreshAgain.current=true;return;}
  clearTimeout(timer.current);
  const generation=owner.current,target=c.targetId;inflight.current=true;
  try{
   const result=await call<{materials:PreparedMaterial[];state:DeliveryCase;intake?:{key:string;fileId:string;name:string;message:string}[]}>('sync-presales-materials',target);
   if(generation!==owner.current||latest.current.targetId!==target)return;
   setIntake(result.intake??[]);setItems(result.materials);setError('');setInitialized(true);
   if(result.state.version>(latest.current.data?.version??0))latest.current.acceptSources(result.state);
   if(result.intake?.length||result.materials.some(item=>item.status==='queued'||item.status==='running'))timer.current=setTimeout(()=>setPoll(value=>value+1),2000);
  }catch(cause){if(generation===owner.current){setError(message(cause));timer.current=setTimeout(()=>setPoll(value=>value+1),8000);}}
  finally{if(generation===owner.current){inflight.current=false;if(refreshAgain.current){refreshAgain.current=false;clearTimeout(timer.current);timer.current=setTimeout(()=>setPoll(value=>value+1),0);}}}
 },[c.targetId,enabled]);
 useEffect(()=>{++owner.current;inflight.current=false;refreshAgain.current=false;setItems([]);setError('');setInitialized(false);void refresh();return()=>{++owner.current;clearTimeout(timer.current);};},[refresh]);
 // SDK 将 effect 绑定到页面 owner；普通 timer 只更新状态，不能在无 owner 的 timer 中调用 RPC。
 useEffect(()=>{if(poll)void refresh();},[poll,refresh]);
 const prepare=async(input:PreparedDocumentInput)=>{
  ++preparationCount.current;setPreparing(true);
  try{
  const target=c.targetId,accepted=await call<PreparedMaterial>('prepare-presales-material',{opportunityId:target,fileId:input.fileId,description:input.description.slice(0,4000)});
  if(latest.current.targetId===target){setItems(previous=>[accepted,...previous.filter(item=>item.attachmentId!==accepted.attachmentId)]);clearTimeout(timer.current);await refresh();}
  }finally{--preparationCount.current;setPreparing(preparationCount.current>0);}
 };
 const clarify=async(item:PreparedMaterial,role:'auto'|'company'|'customer'|'standard'|'internal')=>{
  await call('prepare-presales-material',{opportunityId:c.targetId,fileId:item.attachmentId,
   description:item.description,...(item.source?{source:item.source}:{}),purposeHint:role,...(item.status==='failed'?{retryOf:item.preparationId}:{})});
  clearTimeout(timer.current);await refresh();
 };
 const requireReady=async()=>{
  const result=await call<{materials:PreparedMaterial[];state:DeliveryCase;intake?:{key:string;fileId:string;name:string;message:string}[]}>('sync-presales-materials',c.targetId);
  setIntake(result.intake??[]);setItems(result.materials);
  if(result.state.version>(latest.current.data?.version??0))latest.current.acceptSources(result.state);
  const pending=result.materials.filter(item=>!item.excluded&&['queued','running','needs_clarification','failed'].includes(item.status));
  if(result.intake?.length)throw new Error('业务附件尚未就绪，请等待或本次暂不引用。');
  if(pending.length)throw new Error(`还有 ${pending.length} 份资料未就绪，请先处理资料状态；本次要求已保留。`);
 };
 const exclude=async(item:PreparedMaterial)=>{
  const result=await call<{materials:PreparedMaterial[];state:DeliveryCase;intake?:{key:string;fileId:string;name:string;message:string}[]}>('exclude-presales-material',{opportunityId:c.targetId,preparationId:item.preparationId,excluded:!item.excluded});
  setIntake(result.intake??[]);setItems(result.materials);if(result.state.version>(latest.current.data?.version??0))latest.current.acceptSources(result.state);
 };
 const skipFile=async(key:string)=>{await call('skip-presales-file',{opportunityId:c.targetId,key});await refresh();};
 return {items,intake,skipFile,error,prepare,clarify,exclude,refresh,requireReady,waiting:!!intake.length||!initialized||preparing||!!error||items.some(item=>!item.excluded&&item.status!=='ready')};
}
