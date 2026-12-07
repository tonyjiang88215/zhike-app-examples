import { defineTool } from '@77-zhike/app-sdk/server';
import readWeeklyEvidence from '../../../server/functions/read-weekly-evidence.server';
import type { EvidenceQuery } from '../../../shared/analysis.js';

export default defineTool({
  key:'read-weekly-evidence',name:'读取周会数据依据',
  description:'读取与左侧看板同源的实时经营数据及 App 人工跟进。scope 使用本轮全公司或明确部门；week 为 current 或 prior；若 context 提供 weekStart（YYYY-MM-DD）务必透传。overview 概况；staffing 周配置；certificates 持证；age 超龄；movement 人员变动；daily 当周班次出勤；schedule 排班；acknowledgments 阅知；alerts 预警存量；configuration-distribution 配置分布；attendance 两周考勤；inspections 督导到检查项；projects 项目及动态；temporary 临保汇总；finance 财务汇总；followups 已保存跟进；demonstrations 仅为虚构演示，不得作为实际判断。project 为精确名称；offset 从0开始，每页20行。metrics 覆盖筛选后全部记录，rows只是一页，nextOffset=-1才结束。数据缺失和日期差异见notes。',
  inputSchema:{type:'object',additionalProperties:false,properties:{
    scope:{type:'string',minLength:1,maxLength:100},week:{type:'string',enum:['current','prior']},weekStart:{type:'string',maxLength:20},
    section:{type:'string',enum:['overview','staffing','certificates','age','movement','daily','schedule','acknowledgments','alerts','configuration-distribution','attendance','inspections','projects','temporary','finance','followups','demonstrations']},
    project:{type:'string',maxLength:200},offset:{type:'integer',minimum:0,maximum:10000},
  },required:['scope','week','section']},
  outputSchema:{type:'object',additionalProperties:false,properties:{
    type:{type:'string',const:'weekly-evidence-v1'},scope:{type:'string',maxLength:100},week:{type:'string',enum:['current','prior']},section:{type:'string',maxLength:50},project:{type:'string',maxLength:200},title:{type:'string',maxLength:100},source:{type:'string',maxLength:200},period:{type:'string',maxLength:200},dataKind:{type:'string',enum:['historical','recorded','demo','unavailable']},
    metrics:{type:'array',maxItems:20,items:{type:'object',additionalProperties:false,properties:{label:{type:'string',maxLength:100},value:{type:'string',maxLength:200}},required:['label','value']}},
    columns:{type:'array',maxItems:12,items:{type:'string',maxLength:100}},rows:{type:'array',maxItems:20,items:{type:'array',maxItems:12,items:{type:'string',maxLength:2000}}},
    totalRows:{type:'integer',minimum:0},nextOffset:{type:'integer',minimum:-1},notes:{type:'array',maxItems:12,items:{type:'string',maxLength:1000}},tab:{type:'string',enum:['people','long','temporary','finance']},target:{type:'string',maxLength:100},
  },required:['type','scope','week','section','project','title','source','period','dataKind','metrics','columns','rows','totalRows','nextOffset','notes','tab','target']},
  clientResult:'output',execute(input:EvidenceQuery){return readWeeklyEvidence(input);},
});
