import { financialId, financialRow } from './customer-financial-data.js';
/** 调试入口仅接受有界的报表查询条件，不能变更 URL、输出类型或执行写操作。 */
export function projectReportQuery(
  projectId: string | string[],
  extraJson?: string,
  financialOrgIds?: readonly string[],
) {
  const projectIds = (Array.isArray(projectId) ? projectId : [projectId]).map(financialId);
  if (!projectIds.length || projectIds.length > 50 || new Set(projectIds).size !== projectIds.length) throw new Error('project_report_query_invalid');
  if (extraJson !== undefined && (typeof extraJson !== 'string' || extraJson.length > 8192)) throw new Error('project_report_query_invalid');
  const extra: unknown = extraJson?.trim() ? JSON.parse(extraJson) : [
    {fieldName:'project.billStatusObject',operator:'in',values:['BillStatus.effective']},
    {fieldName:'includeSubmittedBill',operator:'eq',values:[false]},
    {fieldName:'containsInit',operator:'eq',values:[false]},
    {fieldName:'showSubProject',operator:'eq',values:[false]},
  ];
  if (!Array.isArray(extra) || extra.length > 10) throw new Error('project_report_query_invalid');
  const values = extra.map(value => {
    const r = financialRow(value);
    if (Object.keys(r).some(k => !['fieldName','operator','values'].includes(k))
      || typeof r.fieldName !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.]{0,120}$/.test(r.fieldName)
      || !['eq','in','between'].includes(String(r.operator)) || !Array.isArray(r.values) || r.values.length > 100
      || r.values.some(v => !(['string','number','boolean'].includes(typeof v)) || (typeof v === 'string' && v.length > 160))) throw new Error('project_report_query_invalid');
    return {fieldName:r.fieldName,operator:r.operator,values:r.values};
  });
  const orgIds = [...new Set((financialOrgIds ?? []).map(financialId))];
  if (orgIds.length > 0 && !values.some(item => item.fieldName === 'financialOrg')) {
    values.unshift({
      fieldName: 'financialOrg',
      operator: orgIds.length === 1 ? 'eq' : 'in',
      values: orgIds,
    });
  }
  return { criteria: { operator: 'and', values: [{operator:projectIds.length === 1 ? 'eq' : 'in',fieldName:'project',values:projectIds},...values] } };
}
