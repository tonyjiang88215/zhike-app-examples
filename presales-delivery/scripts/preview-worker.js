import { createClientApp } from 'delivery-client';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
const actor=new URL(self.location).searchParams.get('actor')==='delivery'?'delivery':'sales';
let hostSequence=0;const hostPending=new Map();
const guest=createGuestRuntime(createClientApp,message=>{if(message.type==='ui_patch')postMessage(message);},{
  currentUser:{workspaceMemberId:actor,displayName:actor==='delivery'?'实施顾问（模拟）':'销售顾问（模拟）',primaryEmailAddress:null,avatarUrl:null},
  async invokeServerFunction(entryKey,args) {
    const response=await fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryKey,args,actor})});
    const value=await response.json();if(!response.ok)throw new Error(value.error ?? '离线服务未完成');return value;
  },
  async invokeHost(operation,input) {
    if(operation==='conversation')return new Promise((resolve,reject)=>{const id=++hostSequence;hostPending.set(id,{resolve,reject});postMessage({type:'conversation',id,input});});
    if(operation==='openPdfDocument')return new Promise((resolve,reject)=>{const id=++hostSequence;hostPending.set(id,{resolve,reject});postMessage({type:'pdf',id,input,actor});});
    if(operation==='openAssistant')throw new Error('此离线预览没有连接模型。可先使用结构化工作稿；专用 AI 顾问需安装后验证。');
    if(operation==='openExternalUrl'){postMessage({type:'external',url:input.url});return null;}
    throw new Error('此宿主动作需在真实安装中使用。');
  },
});
self.addEventListener('message',async({data})=>{
  try {
    if(data.type==='pdf-result'||data.type==='host-result'){const item=hostPending.get(data.id);hostPending.delete(data.id);if(data.error)item?.reject(new Error(data.error));else item?.resolve(data.value);return;}
    if(data.type==='mount')guest.mount('delivery-preview','workbench',{params:{opportunityId:'opp-1',...(__PRESALES_PREVIEW__?{}:{experience:'legacy'})}});
    else if(data.type==='dispatch'){const value=await guest.dispatch('delivery-preview',data.callbackId,data.args,String(data.id));postMessage({type:'result',id:data.id,value});}
  }catch(error){postMessage({type:'failure',id:data.id,message:error instanceof Error?error.message:'预览失败'});}
});
