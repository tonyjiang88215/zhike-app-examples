import {defineTool} from '@77-zhike/app-sdk/server';
import type {JsonValue} from '@77-zhike/app-sdk';
import {execute} from '../../../server/agent-tools/edit-delivery.js';
export default defineTool({
  key:'edit-delivery',name:'修改已有文书并内部复核',description:'已有文书必须从 read-delivery 返回的 revision 基准修改。edits 每项只改一个允许单元，before 是该单元内需要修改的唯一连续原文，after 是该片段的新文字，系统保留其他字符；不传未变单元。标题用 titles，更新事实依据用 citations。只有系统 rewriteKinds 中用户明确许可的文书能通过 rewrites 全文改写；不得自行升级。newDocuments 只能补首次缺件。配套稿自动沿用，不重抄全文。返回 reviewing 后继续四类复核并 suggest-delivery，尚未送审。',
  inputSchema:{type:'object',additionalProperties:false,properties:{
    opportunityId:{type:'string',maxLength:100},basis:{type:'integer',minimum:0},editId:{type:'string',maxLength:100},
    edits:{type:'array',maxItems:24,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['initial','solution','scope','handover','blueprint','plan','acceptance','service']},unitId:{type:'string',maxLength:100},before:{type:'string',maxLength:1200},after:{type:'string',maxLength:8192}},required:['kind','unitId','before','after']}},
    rewrites:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['initial','solution','scope','handover','blueprint','plan','acceptance','service']},title:{type:'string',maxLength:160},content:{type:'string',maxLength:8192},sourceIds:{type:'array',minItems:1,maxItems:20,items:{type:'string',maxLength:100}}},required:['kind','title','content','sourceIds']}},
    newDocuments:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['initial','solution','scope','handover','blueprint','plan','acceptance','service']},title:{type:'string',maxLength:160},content:{type:'string',maxLength:8192},sourceIds:{type:'array',minItems:1,maxItems:20,items:{type:'string',maxLength:100}}},required:['kind','title','content','sourceIds']}},
    titles:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['initial','solution','scope','handover','blueprint','plan','acceptance','service']},title:{type:'string',maxLength:160}},required:['kind','title']}},
    citations:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['initial','solution','scope','handover','blueprint','plan','acceptance','service']},sourceIds:{type:'array',minItems:1,maxItems:20,items:{type:'string',maxLength:100}}},required:['kind','sourceIds']}}
  },required:['opportunityId','basis','editId','edits','rewrites','newDocuments','titles']},
  outputSchema:{type:'object',additionalProperties:false,properties:{status:{type:'string',enum:['reviewing','needs_revision']},reviewId:{type:'string',maxLength:100},context:{type:'array',maxItems:16,items:{type:'string',maxLength:8192}},message:{type:'string',maxLength:1000}},required:['status','message']},
  async execute(input:JsonValue):Promise<JsonValue>{return execute(input);}
});
