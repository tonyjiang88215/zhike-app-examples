import { createCurrentUserErp } from './erp-api.js';
import { financialId } from './customer-financial-data.js';
import { readReportXlsx, reportProjectCode } from './project-report-xlsx.js';
import { projectReportQuery } from './project-report-query.js';
import { inputObject, reader } from './project-workbench/read.js';

/** 只读接口验证：沿用当前成员身份，不缓存业务结果、不修改 ERP 或连接。 */
export async function readProjectEconomics(input: { projectId?: string; projectIds?: string[]; reportDefinitionId: string; reportCriteriaJson?: string }, options: { request?: Awaited<ReturnType<typeof createCurrentUserErp>>; allowMissing?: boolean; compact?: boolean } = {}) {
  const r = inputObject(input, ['projectId', 'projectIds', 'reportDefinitionId', 'reportCriteriaJson']);
  if ((r.projectId === undefined) === (r.projectIds === undefined) || (r.projectIds !== undefined && !Array.isArray(r.projectIds))) throw new Error('project_input_invalid');
  const keys = (r.projectIds === undefined ? [r.projectId] : r.projectIds as unknown[]).map(financialId);
  if (!keys.length || keys.length > 20 || new Set(keys).size !== keys.length) throw new Error('project_input_invalid');
  const reportDefinitionId = financialId(r.reportDefinitionId);
  const request = options.request ?? await createCurrentUserErp(), read = reader(request);
  const visible = await read('Project', ['id', 'code', 'name', 'customerId', 'progressRate', 'stagesCount',
    ...(options.compact ? ['planEndDate',{fieldName:'stages',fields:['id','name','statusId','planEndDate','endDate']}] : [{ fieldName: 'stages', fields: ['id', 'projectId', 'name', 'statusId', 'endDate', 'planStartDate', 'planEndDate'] }])],
  `(${keys.map(key=>`(id = '${key}' or code = '${key}')`).join(' or ')}) and (billStatus = 'BillStatus.effective' or billStatus = 'BillStatus.closed')`);
  const projects = keys.map(key=>{
    const matches=visible.filter(project=>project.id===key||project.code===key);
    if(matches.length!==1)throw new Error('project_not_visible');
    return matches[0]!;
  });
  const ids=projects.map(project=>financialId(project.id)),codes=projects.map(project=>reportProjectCode(project.code));
  if(new Set(ids).size!==ids.length||new Set(codes).size!==codes.length)throw new Error('project_input_invalid');
  const queryObject = projectReportQuery(ids, r.reportCriteriaJson as string | undefined);
  let reportResult: unknown;
  try {
    const exported = await request<unknown>('/v2/reportdefinition', { id: reportDefinitionId, outputType: 'excel', queryObject });
    if (typeof exported !== 'string') throw new Error('project_report_export_invalid');
    const url = new URL(exported);if(url.protocol!=='https:'||url.username||url.password)throw new Error('project_report_export_invalid');
    const file = await fetch(exported,{redirect:'manual',signal:AbortSignal.timeout(10000)});
    if(!file.ok)throw new Error('project_report_download_failed');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const parsed=await readReportXlsx(bytes,codes);
    if(parsed.projects.some(project=>project.matchedRows>1||(!options.allowMissing&&project.matchedRows!==1)))throw new Error('project_report_project_missing_or_ambiguous');
    reportResult={definitionId:reportDefinitionId,...parsed};
  } catch (error) {
    const e = error as { message?: string; status?: number; erpDetails?: unknown };
    reportResult = { error: e.message, status: e.status, details: e.erpDetails };
  }
  const result = { readAt: new Date().toISOString(), projects, ...(projects.length===1?{project:projects[0]}:{}), report: reportResult };
  const serialized = JSON.stringify(result);
  if (new TextEncoder().encode(serialized).byteLength > 128 * 1024) throw new Error('project_report_too_large');
  return JSON.parse(serialized) as typeof result;
}
