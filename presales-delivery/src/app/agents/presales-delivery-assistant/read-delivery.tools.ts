import {defineTool} from '@77-zhike/app-sdk/server';
import type {JsonValue} from '@77-zhike/app-sdk';
import {execute} from '../../../server/agent-tools/read-delivery.js';
export default defineTool({
  key:'read-delivery',clientResult:'output',name:'读取当前业务和来源',description:'读取一次当前成员获权商机的准确版本、系统确定的阶段、产品依据、客户资料和缺口。只需opportunityId，不要猜阶段。status=ready后已有稿用edit-delivery，新稿或纯建议用review-delivery，不重复读取同一资料；unavailable按message具体处理，不能循环相同请求。不改业务状态。',
  inputSchema:{type:'object',additionalProperties:false,properties:{opportunityId:{type:'string',maxLength:100,pattern:'^[A-Za-z0-9_-]+$'},purpose:{type:'string',enum:['customer','implementation','acceptance']},editId:{type:'string',maxLength:100}},required:['opportunityId']},
  outputSchema:{type:'object',additionalProperties:false,properties:{status:{type:'string',enum:['ready','unavailable']},message:{type:'string',maxLength:1000},opportunityId:{type:'string',maxLength:100},basis:{type:'integer',minimum:0},purpose:{type:'string',enum:['customer','implementation','acceptance']},context:{type:'array',maxItems:8,items:{type:'string',maxLength:8192}}},required:['status','message']},
  async execute(input:{opportunityId:string;purpose?:'customer'|'implementation'|'acceptance';editId?:string}):Promise<JsonValue> {return execute(input);},
});
