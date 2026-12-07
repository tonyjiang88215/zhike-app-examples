import { financialId, financialRow } from './customer-financial-data.js';

export type ErxReportCriterion = {
  name: string;
  operator: 'eq' | 'in' | 'between';
  value: string | number | boolean | Array<string | number | boolean>;
};

export type ErxReportMetaCriterion = {
  name?: unknown;
  inputSchema?: unknown;
};

const DEFAULT_RECORD_REF_TYPES: Record<string, string> = {
  project: 'Project',
  financialOrg: 'Organization',
};

function findRecordRefObjectType(schema: unknown): string | null {
  if (!schema || typeof schema !== 'object') return null;
  const rec = schema as Record<string, unknown>;
  if (rec.format === 'record-ref' && typeof rec.objectType === 'string' && rec.objectType.trim()) {
    return rec.objectType.trim();
  }
  for (const val of Object.values(rec)) {
    if (Array.isArray(val)) {
      for (const item of val) {
        const found = findRecordRefObjectType(item);
        if (found) return found;
      }
    } else if (val && typeof val === 'object') {
      const found = findRecordRefObjectType(val);
      if (found) return found;
    }
  }
  return null;
}

function formatCriterionScalar(value: string | number | boolean, recordRefType: string | null): string | number | boolean {
  if (recordRefType && typeof value === 'string' && value && !value.includes(':')) {
    return `${recordRefType}:${value}`;
  }
  return value;
}

/** 调试入口仅接受有界的报表查询条件，输出符合 `/erx/api/v1/reports/{reportId}/query` 契约的顶层 `criteria` 数组。 */
export function projectReportQuery(
  projectId: string | string[],
  extraJson?: string,
  financialOrgIds?: readonly string[],
  reportMetaCriteria?: readonly ErxReportMetaCriterion[],
): { criteria: ErxReportCriterion[] } {
  const projectIds = (Array.isArray(projectId) ? projectId : [projectId]).map(financialId);
  if (!projectIds.length || projectIds.length > 50 || new Set(projectIds).size !== projectIds.length) throw new Error('project_report_query_invalid');
  if (extraJson !== undefined && (typeof extraJson !== 'string' || extraJson.length > 8192)) throw new Error('project_report_query_invalid');
  const extra: unknown = extraJson?.trim() ? JSON.parse(extraJson) : [
    { fieldName: 'project.billStatusObject', operator: 'in', values: ['BillStatus.effective'] },
    { fieldName: 'includeSubmittedBill', operator: 'eq', values: [false] },
    { fieldName: 'containsInit', operator: 'eq', values: [false] },
    { fieldName: 'showSubProject', operator: 'eq', values: [false] },
  ];
  if (!Array.isArray(extra) || extra.length > 10) throw new Error('project_report_query_invalid');
  const rawEntries = extra.map(value => {
    const r = financialRow(value);
    if (Object.keys(r).some(k => !['fieldName', 'operator', 'values'].includes(k))
      || typeof r.fieldName !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.]{0,120}$/.test(r.fieldName)
      || !['eq', 'in', 'between'].includes(String(r.operator)) || !Array.isArray(r.values) || r.values.length > 100
      || r.values.some(v => !(['string', 'number', 'boolean'].includes(typeof v)) || (typeof v === 'string' && v.length > 160))) {
      throw new Error('project_report_query_invalid');
    }
    return {
      fieldName: r.fieldName,
      operator: r.operator as 'eq' | 'in' | 'between',
      values: r.values as Array<string | number | boolean>,
    };
  });

  const orgIds = [...new Set((financialOrgIds ?? []).map(financialId))];
  if (orgIds.length > 0 && !rawEntries.some(item => item.fieldName === 'financialOrg')) {
    rawEntries.unshift({
      fieldName: 'financialOrg',
      operator: orgIds.length === 1 ? 'eq' : 'in',
      values: orgIds,
    });
  }

  const allEntries = [
    { fieldName: 'project', operator: (projectIds.length === 1 ? 'eq' : 'in') as 'eq' | 'in', values: projectIds },
    ...rawEntries,
  ];

  const metaNames = new Set<string>();
  const refTypes = new Map<string, string>(Object.entries(DEFAULT_RECORD_REF_TYPES));
  if (Array.isArray(reportMetaCriteria) && reportMetaCriteria.length > 0) {
    for (const item of reportMetaCriteria) {
      if (typeof item?.name === 'string' && item.name.trim()) {
        const name = item.name.trim();
        metaNames.add(name);
        const refType = findRecordRefObjectType(item.inputSchema);
        if (refType) refTypes.set(name, refType);
      }
    }
  }

  const criteria: ErxReportCriterion[] = [];
  for (const entry of allEntries) {
    if (metaNames.size > 0 && !metaNames.has(entry.fieldName)) continue;
    const refType = refTypes.get(entry.fieldName) ?? null;
    const formatted = entry.values.map(v => formatCriterionScalar(v, refType));
    if (entry.operator === 'eq') {
      if (formatted.length !== 1) throw new Error('project_report_query_invalid');
      criteria.push({ name: entry.fieldName, operator: 'eq', value: formatted[0]! });
    } else {
      criteria.push({ name: entry.fieldName, operator: entry.operator, value: formatted });
    }
  }

  return { criteria };
}
