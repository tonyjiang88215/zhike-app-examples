import { getRecord, queryExternalRecords } from '../zhike-open-api.js';
export const PROJECT_FIELD_TYPES = {
  projectCode: 'text', projectName: 'text', customerCode: 'text', customerRecordId: 'text', category: 'text',
  ownerDepartment: 'text', ownerUser: 'text', plannedStart: 'date', plannedEnd: 'date', documentStatus: 'text',
  businessStatus: 'text', riskLevel: 'text', contractAmount: 'number', income: 'number', dynamicCost: 'number',
  grossProfit: 'number', grossMargin: 'number', precision: 'number', snapshotDate: 'date', scope: 'text', profitBoundary: 'text',
} as const;
type Key = keyof typeof PROJECT_FIELD_TYPES;
export type ProjectSourceConfig = { sourceId: string; fields: Record<Key, string> };
export type ErpProjectSnapshot = { recordId: string;
  /** 共享快照中 recordId 是稳定 ERP Project ID，originKey 隔离外部环境/组织，非快照行 ID。 */
  originKey?: string; currency?: string;
  receivedAmount?: number | null; invoicedAmount?: number | null; outstandingAmount?: number | null; overdueAmount?: number | null;
  snapshotBatchId?: string;
} & {
  [K in Key]: typeof PROJECT_FIELD_TYPES[K] extends 'number' ? number | null : string | null;
};
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
export function parseProjectSource(value: unknown): ProjectSourceConfig {
  const v = value as Partial<ProjectSourceConfig>;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !validId(v.sourceId) || !v.fields || typeof v.fields !== 'object'
    || Array.isArray(v.fields) || Object.keys(v).some(k => !['sourceId', 'fields'].includes(k))
    || Object.keys(v.fields).length !== Object.keys(PROJECT_FIELD_TYPES).length
    || Object.keys(PROJECT_FIELD_TYPES).some(k => !validId(v.fields![k as Key]))
    || new Set(Object.values(v.fields)).size !== Object.keys(PROJECT_FIELD_TYPES).length) throw new Error('operating_project_config_invalid');
  return { sourceId: v.sourceId, fields: { ...v.fields } };
}
function cell(value: unknown, type: string): string | number | null {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'number') {
    if ((typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value)))
      || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 1e12) throw new Error('operating_project_value_invalid');
    return Number(value);
  }
  if (typeof value !== 'string' || value.length > 8192) throw new Error('operating_project_value_invalid');
  if (type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))
    || new Date(value).toISOString().slice(0,10) !== value)) throw new Error('operating_project_date_invalid');
  return value;
}
/** 回读客户权限后查询正式来源；编码与稳定客户引用必须同时匹配，不从名称推断。 */
export async function readProjectSnapshots(config: ProjectSourceConfig, accountId: string, customerCode: string) {
  if (!validId(accountId) || !validId(customerCode)) throw new Error('operating_project_scope_invalid');
  const account = await getRecord('accounts', accountId);
  if (account.objectSlug !== 'accounts' || account.recordId !== accountId) throw new Error('operating_project_account_unavailable');
  const items: ErpProjectSnapshot[] = [], ids = new Set<string>(), codes = new Set<string>(), cursors = new Set<string>();
  let cursor: string | undefined, schema: string | undefined, revision: number | undefined;
  do {
    const page = await queryExternalRecords(config.sourceId, { fields: Object.values(config.fields),
      filters: [{ field: config.fields.customerRecordId, operator: 'eq', value: accountId },
        { field: config.fields.customerCode, operator: 'eq', value: customerCode }], limit: 100, ...(cursor ? { cursor } : {}) });
    if (page.sourceId !== config.sourceId || !page.schemaHash || !Number.isSafeInteger(page.dataRevision) || page.dataRevision < 1
      || !Array.isArray(page.items) || !Array.isArray(page.fields)) throw new Error('operating_project_snapshot_invalid');
    if (schema && (page.schemaHash !== schema || page.dataRevision !== revision)) throw new Error('operating_project_snapshot_changed');
    schema = page.schemaHash; revision = page.dataRevision;
    const fields = new Map(page.fields.map(f => [f.fieldSlug, f.valueType]));
    if (Object.entries(PROJECT_FIELD_TYPES).some(([k,t]) => fields.get(config.fields[k as Key]) !== t)) throw new Error('operating_project_field_unavailable');
    for (const row of page.items) {
      if (!validId(row.recordId) || row.revision !== revision || ids.has(row.recordId) || !row.values) throw new Error('operating_project_row_invalid');
      const values = Object.fromEntries(Object.entries(PROJECT_FIELD_TYPES).map(([k,t]) => [k, cell(row.values[config.fields[k as Key]],t)])) as { [K in Key]: typeof PROJECT_FIELD_TYPES[K] extends 'number' ? number | null : string | null };
      if (values.customerCode !== customerCode || values.customerRecordId !== accountId || !values.projectCode || !values.projectName || codes.has(values.projectCode)) throw new Error('operating_project_customer_mismatch');
      ids.add(row.recordId); codes.add(values.projectCode); items.push({ recordId: row.recordId, ...values });
      if (items.length > 5000) throw new Error('operating_project_capacity_exceeded');
    }
    if (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor))) throw new Error('operating_project_cursor_invalid');
    if (page.nextCursor) cursors.add(page.nextCursor);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { sourceId: config.sourceId, schemaHash: schema!, dataRevision: revision!, items };
}
