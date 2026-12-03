import { readAssistantProject } from './project-workbench/assistant.js';
import { inputObject } from './project-workbench/read.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { analyzeEconomics } from '../shared/operating-analysis.js';

export type OperatingProjectEvidenceInput={projectId:string;stage:string;period:'7d'|'30d'|'all';offset?:number;section?:'execution'|'overview'|'changes'|'timesheets'|'finance';sourceIds?:string[]};
/** 经营分析的会计口径与业务单据分开；不向毛利调查混入不可相加的费用合计。 */
export async function readOperatingProjectEvidence(input:OperatingProjectEvidenceInput){
  const raw=typeof input==='string'?JSON.parse(input):input;
  const r=inputObject(raw,['projectId','stage','period','offset','section','sourceIds']);
  if(r.section==='overview'){
    const value=await readAssistantProject({...r,section:'execution'},'internal');
    return {...value,section:'overview' as const,scopeNotes:['当前为项目执行依据；会计收入、成本、毛利通过analyze-operating读取同批项目利润报表。变更或工时原因按问题继续查，不将业务费用与会计毛利混算。','仅生效/关闭范围，不从未查到单据推断无合同、未投入或无人填报。']};
  }
  if(r.section==='finance'){
    if(r.offset!==undefined&&r.offset!==0)throw new Error('operating_finance_offset_invalid');
    if(r.sourceIds!==undefined&&(!Array.isArray(r.sourceIds)||r.sourceIds.some(id=>id!=='research:finance')))throw new Error('operating_finance_source_invalid');
    // 根项目仍由当前人员重新获权读取；缓存本身也会批量核验可读项目。
    const value=await readAssistantProject({projectId:r.projectId,stage:'all',period:'all',section:'execution'},'internal');
    const economics=await readOperatingEconomics(),report=analyzeEconomics(economics,{view:'profit',projectId:value.projectId},value.asOfDate);
    const row=report.rows[0];
    const {nextOffset:_nextOffset,...base}=value;
    return {...base,section:'finance' as const,stage:'all',stageName:'整个项目',period:'all' as const,totalSources:1,
      sources:[{id:'research:finance',label:'项目利润报表（会计口径）',text:`项目：${value.projectName}。报表读取状态：${report.status}；截至${report.capturedAt??'未提供'}。已入账收入${row?.income??'未知'}、已入账成本${row?.cost??'未知'}、报表毛利${row?.grossProfit??'未知'}，单位${report.currencyCode}元。毛利直接取报表，不用所列收入减成本替代。`}],
      scopeNotes:['当前接口未交付能够还原报表毛利的互斥会计归集明细，因此不能由此确认亏损业务原因。','报销、应付、分摊与工时单属于独立业务单据，不能相加或与会计报表作差额；此工具不将它们作为毛利归因依据。单项目执行助手仍可分别查看原有单据。','原因应继续核对相关项目执行原文；客户的新采购事项不证明历史项目无合同或导致亏损。']};
  }
  const value=await readAssistantProject(raw,'internal');
  return {...value,scopeNotes:[...(value.scopeNotes??[]).slice(0,18),'阶段累计、任务累计与工时单不是同一统计层级，数值不同本身不构成矛盾。','客户资料只有明确关联此项目及对应事项时才能用来解释其原因；未读到的记录不等于不存在。']};
}
