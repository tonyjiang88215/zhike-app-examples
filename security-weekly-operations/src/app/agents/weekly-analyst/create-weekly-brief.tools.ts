import { defineTool, getCurrentUser } from '@77-zhike/app-sdk/server';
import { buildWeeklyBrief } from '../../../server/dashboard/brief.js';
import { getDashboardAccess } from '../../../server/dashboard/access.js';
import { loadLiveWeeklySnapshot } from '../../../server/dashboard/erp-snapshot.js';
import type { BriefInput } from '../../../shared/brief.js';

export default defineTool({
  key:'create-weekly-brief',name:'整理人员经营简报',
  description:'用户明确要求报告或简报时使用。仅支持人员配置 staffing、持证 certificates、超龄 age，topics 可选择一至三项并决定顺序。读取同源历史 JSON 全部分页，代码计算事实、图表和重点项目清单，返回可在本 App 打开的简报。scope/week/project 沿用当前范围；project 必须是已读取的精确名称。可选择最多三个待核查的 questions，每项只带 topic、project（部门整体问题用空字符串）；工具按该项目的数据生成核查问题。不传问题正文、HTML、经营结论或金额；普通问答不调用。',
  inputSchema:{type:'object',additionalProperties:false,properties:{
    scope:{type:'string',minLength:1,maxLength:100},week:{type:'string',enum:['current','prior']},weekStart:{type:'string',maxLength:20},project:{type:'string',maxLength:200},
    topics:{type:'array',minItems:1,maxItems:3,items:{type:'string',enum:['staffing','certificates','age']}},
    questions:{type:'array',maxItems:3,items:{type:'object',additionalProperties:false,properties:{topic:{type:'string',enum:['staffing','certificates','age']},project:{type:'string',maxLength:200}},required:['topic','project']}},
  },required:['scope','week','topics']},
  outputSchema:{type:'object',additionalProperties:false,properties:{
    type:{type:'string',const:'weekly-brief-v1'},title:{type:'string',maxLength:250},scope:{type:'string',maxLength:100},week:{type:'string',enum:['current','prior']},project:{type:'string',maxLength:200},
    sections:{type:'array',minItems:1,maxItems:3,items:{type:'object',additionalProperties:false,properties:{
      topic:{type:'string',enum:['staffing','certificates','age']},title:{type:'string',maxLength:100},period:{type:'string',maxLength:200},source:{type:'string',maxLength:200},status:{type:'string',enum:['historical','unavailable']},
      headline:{type:'string',maxLength:250},summary:{type:'string',maxLength:1000},boundary:{type:'string',maxLength:1000},check:{type:'string',maxLength:2000},selection:{type:'string',maxLength:250},totalRows:{type:'integer',minimum:0},
      metrics:{type:'array',maxItems:4,items:{type:'object',additionalProperties:false,properties:{label:{type:'string',maxLength:100},value:{type:'string',maxLength:100}},required:['label','value']}},
      columns:{type:'array',maxItems:8,items:{type:'string',maxLength:100}},rows:{type:'array',maxItems:12,items:{type:'array',maxItems:8,items:{type:'string',maxLength:200}}},
      bars:{type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{label:{type:'string',maxLength:200},value:{type:'number',minimum:0},unit:{type:'string',maxLength:10}},required:['label','value','unit']}},
    },required:['topic','title','period','source','status','headline','summary','boundary','check','selection','totalRows','metrics','columns','rows','bars']}},
    questions:{type:'array',maxItems:3,items:{type:'object',additionalProperties:false,properties:{topic:{type:'string',enum:['staffing','certificates','age']},project:{type:'string',maxLength:200},question:{type:'string',maxLength:160}},required:['topic','project','question']}},
  },required:['type','title','scope','week','project','sections','questions']},
  clientResult:'output',
  async execute(input:BriefInput){
    getCurrentUser();
    const live=await loadLiveWeeklySnapshot({ weekStart: input.weekStart });
    const access=getDashboardAccess(live.departments.map(d=>d.name).filter(Boolean));
    return buildWeeklyBrief(input,access,live);
  },
});
