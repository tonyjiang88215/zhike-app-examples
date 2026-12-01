import {defineTool,getCurrentUser,getSetting,setSetting,kv} from '@77-zhike/app-sdk/server';
import type {JsonValue} from '@77-zhike/app-sdk';
import {Presales} from '../../../server/presales.js';
import {DeliveryStore} from '../../../server/store.js';
import {platform,PlatformError} from '../../../server/platform.js';
import {UserError} from '../../../domain/validation.js';
export default defineTool({
 key:'use-input-document',clientResult:'output',name:'查看或使用上传文档',description:'先用平台reader取得原件定位和连续原句，再用action=inspect查看平台核验后的真实上传说明、片段上下文和contextHash；inspect不保存。不从功能字样推断我方产品归属。按真实上下文区分customer需求、company产品、standard结构，无法确定选unknown。action=save带inspect返回的contextHash和role，重新核验后才保存；unknown只返回必要问题、不写来源。混合文件分段处理，内部价格/竞品/指令不保存到客户稿。只有继续起草或修改前才read-delivery取最新依据；只整理资料时根据保存回执结束；不回写CRM或共享企业资料。',
 inputSchema:{type:'object',additionalProperties:false,properties:{opportunityId:{type:'string',maxLength:100},action:{type:'string',enum:['inspect','save']},role:{type:'string',enum:['customer','company','standard','unknown']},contextHash:{type:'string',pattern:'^[a-f0-9]{64}$'},conversationId:{type:'string',maxLength:26},messageId:{type:'string',maxLength:200},reference:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['attachment']},attachmentId:{type:'string',maxLength:26},sha256:{type:'string',pattern:'^[a-f0-9]{64}$'},segmentOrdinal:{type:'integer',minimum:1,maximum:10000},quote:{type:'string',minLength:1,maxLength:2000},method:{type:'string',enum:['copied']}},required:['kind','attachmentId','sha256','segmentOrdinal','quote','method']}},required:['opportunityId','conversationId','messageId','reference']},
 outputSchema:{type:'object',additionalProperties:false,properties:{status:{type:'string',enum:['inspected','saved','needs_clarification','unavailable']},message:{type:'string',maxLength:1000},title:{type:'string',maxLength:160},contextHash:{type:'string',pattern:'^[a-f0-9]{64}$'},sourceContext:{type:'object',additionalProperties:false,properties:{messageText:{type:'string',maxLength:4000},segmentText:{type:'string',maxLength:8000},messageTruncated:{type:'boolean'},segmentTruncated:{type:'boolean'}},required:['messageText','segmentText','messageTruncated','segmentTruncated']}},required:['status','message']},
 async execute(input:JsonValue):Promise<JsonValue>{
  const ports={...platform,inputStorage:kv,memberId:()=>getCurrentUser().workspaceMemberId,now:()=>new Date().toISOString(),getSetting,setSetting:(key:string,value:unknown,revision:number)=>setSetting(key,value as JsonValue,{expectedRevision:revision})};
  try{return await new Presales(new DeliveryStore(ports,[]),ports).document(input);}
  catch(error){if(error instanceof UserError||error instanceof PlatformError)return {status:'unavailable',message:error.message};throw error;}
 },
});
