import { getSetting } from '@77-zhike/app-sdk/server';
import { parseProjectSource, type ProjectSourceConfig } from './project-source.js';
import { allPages } from '../mappings/pages.js';
import { listRecords, queryExternalRecords, type WorkspaceRecord, type ExternalRecordPage } from '../zhike-open-api.js';
import { projectCustomer } from './model.js';
import { SNAPSHOT_SETTING } from './snapshot-store.js';
import { readSnapshotMap } from './snapshot-read.js';

export const ERP_SOURCE_KEY = 'customer-operations-erp-source';
// 只保存来源、公开字段 slug 与客户引用；金额和诊断不能进入 App Setting。
export const ERP_FIELD_TYPES = {
  customerCode: 'text', customerName: 'text', snapshotDate: 'date', scope: 'text',
  contractGross: 'number', contractNet: 'number', received: 'number', outstanding: 'number',
  overdueReceivables: 'number', payable: 'number', labor: 'number', expenses: 'number', allocatedExpenses: 'number',
  projectCount: 'number', activeProjects: 'number', closedProjects: 'number', overdueProjects: 'number',
  contractStatus: 'text', contractExpiresAt: 'date', coverage: 'text', profitBoundary: 'text',
} as const;
type FieldKey = keyof typeof ERP_FIELD_TYPES;
export type ErpSourceConfig = {
  version: 1; sourceId: string; fields: Record<FieldKey, string>; customerCodes: Record<string, string>; projects?: ProjectSourceConfig;
};
export type ErpCustomerSnapshot = { accountId: string; recordId: string;
  /** 正式合同快照的 outstanding 是合同待回款，不能标作应收科目余额。 */
  amountBasis?: 'contract-outstanding'; currencyCode?: string;
} & {
  [K in FieldKey]: typeof ERP_FIELD_TYPES[K] extends 'number' ? number | null : string | null;
};
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const invalid = () => new Error('operating_erp_config_invalid');
export function parseErpSource(value: unknown): ErpSourceConfig | null {
  if (value === null) return null;
  if (!object(value) || value.version !== 1 || !validId(value.sourceId) || !object(value.fields) || !object(value.customerCodes)
    || Object.keys(value).some(k => !['version', 'sourceId', 'fields', 'customerCodes', 'projects'].includes(k))) throw invalid();
  const fields = Object.create(null) as ErpSourceConfig['fields'];
  if (Object.keys(value.fields).length !== Object.keys(ERP_FIELD_TYPES).length) throw invalid();
  for (const key of Object.keys(ERP_FIELD_TYPES) as FieldKey[]) {
    const slug = value.fields[key];
    if (!validId(slug)) throw invalid();
    fields[key] = slug;
  }
  if (new Set(Object.values(fields)).size !== Object.keys(fields).length) throw invalid();
  const customerCodes = Object.create(null) as Record<string, string>, codes = new Set<string>();
  const entries = Object.entries(value.customerCodes);
  if (!entries.length || entries.length > 100) throw invalid();
  for (const [id, code] of entries) {
    if (!validId(id) || !validId(code) || codes.has(code)) throw invalid();
    customerCodes[id] = code; codes.add(code);
  }
  return { version: 1, sourceId: value.sourceId, fields, customerCodes, ...(value.projects === undefined ? {} : { projects: parseProjectSource(value.projects) }) };
}
function verifyCatalog(config: ErpSourceConfig, page: ExternalRecordPage) {
  if (page.sourceId !== config.sourceId || !page.schemaHash || !Number.isSafeInteger(page.dataRevision) || page.dataRevision < 1
    || !Array.isArray(page.fields) || !Array.isArray(page.items)) throw new Error('operating_erp_snapshot_invalid');
  const fields = new Map(page.fields.map(f => [f.fieldSlug, f]));
  for (const key of Object.keys(ERP_FIELD_TYPES) as FieldKey[]) {
    if (fields.get(config.fields[key])?.valueType !== ERP_FIELD_TYPES[key]) throw new Error('operating_erp_field_unavailable');
  }
}
function cell(value: unknown, type: string): number | string | null {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'number') {
    if ((typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value)))
      || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 1e12) throw new Error('operating_erp_value_invalid');
    return Number(value);
  }
  if (typeof value !== 'string' || value.length > 8192) throw new Error('operating_erp_value_invalid');
  if (type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))
    || new Date(value).toISOString().slice(0, 10) !== value)) throw new Error('operating_erp_date_invalid');
  return value;
}
export async function readErpSnapshots(config: ErpSourceConfig) {
  // 引用不是授权。先回读当前安装获权客户，再用同一安装凭据查询外部正式数据。
  const accounts = await allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) }));
  return projectErpSnapshots(config, accounts);
}
async function projectErpSnapshots(config: ErpSourceConfig, accounts: WorkspaceRecord[]) {
  const accountIds = new Set(accounts.map(a => projectCustomer(a).id));
  if (accountIds.size !== accounts.length) throw new Error('operating_account_duplicate');
  const byCode = new Map(Object.entries(config.customerCodes).filter(([id]) => accountIds.has(id)).map(([id, code]) => [code, id]));
  const items: ErpCustomerSnapshot[] = [], rowIds = new Set<string>(), codes = new Set<string>(), cursors = new Set<string>();
  let cursor: string | undefined, basis: ExternalRecordPage | null = null;
  do {
    const page = await queryExternalRecords(config.sourceId, { fields: Object.values(config.fields), limit: 100, ...(cursor ? { cursor } : {}) });
    verifyCatalog(config, page);
    if (basis && (page.schemaHash !== basis.schemaHash || page.dataRevision !== basis.dataRevision)) throw new Error('operating_erp_snapshot_changed');
    basis ??= page;
    for (const row of page.items) {
      const code = row.values?.[config.fields.customerCode];
      if (!validId(row.recordId) || row.revision !== page.dataRevision || !validId(code) || rowIds.has(row.recordId) || codes.has(code)) throw new Error('operating_erp_row_invalid');
      rowIds.add(row.recordId); codes.add(code);
      if (rowIds.size > 5000) throw new Error('operating_erp_snapshot_too_large');
      const accountId = byCode.get(code);
      if (!accountId) continue; // 不以客户名称替代稳定编码映射，不展示当前不可读客户。
      const values = Object.fromEntries((Object.keys(ERP_FIELD_TYPES) as FieldKey[]).map(key => [key, cell(row.values[config.fields[key]], ERP_FIELD_TYPES[key])]));
      for (const key of ['projectCount', 'activeProjects', 'closedProjects', 'overdueProjects']) {
        const count = values[key];
        if (count !== null && (!Number.isSafeInteger(count) || Number(count) < 0)) throw new Error('operating_erp_count_invalid');
      }
      items.push({ accountId, recordId: row.recordId, ...values } as ErpCustomerSnapshot);
    }
    if (page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor))) throw new Error('operating_erp_cursor_invalid');
    if (page.nextCursor) cursors.add(page.nextCursor);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { sourceId: config.sourceId, schemaHash: basis!.schemaHash, dataRevision: basis!.dataRevision, items,
    accountCount: accounts.length, mappedCount: byCode.size, readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
}
export async function readOperatingErp() {
  const config = parseErpSource((await getSetting(ERP_SOURCE_KEY)).value);
  if (!config) return { status: 'not-configured' as const };
  return { status: 'ready' as const, ...await readErpSnapshots(config) };
}

/** 首屏只读获权目录和 ERP；复用同一次目录核验，不启动经营正文或报价读取。 */
export async function readOperatingMap() {
  const [accounts, setting, snapshot] = await Promise.all([
    allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) })),
    getSetting(ERP_SOURCE_KEY).then(value => ({ value }), () => ({ failed: true as const })),
    getSetting(SNAPSHOT_SETTING).then(value => ({ value }), () => ({ failed: true as const })),
  ]);
  const items = accounts.map(projectCustomer);
  if (new Set(items.map(c => c.id)).size !== items.length) throw new Error('operating_account_duplicate');
  const directory = { items, readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
  try {
    if ('failed' in snapshot) throw new Error('operating_snapshot_setting_unavailable');
    const persisted = await readSnapshotMap(accounts, snapshot.value.value);
    if (persisted) return { directory, erp: persisted, erpFailed: false };
    if ('failed' in setting) throw new Error('operating_erp_setting_unavailable');
    const config = parseErpSource(setting.value.value);
    const erp = config ? { status: 'ready' as const, ...await projectErpSnapshots(config, accounts) }
      : { status: 'not-configured' as const };
    return { directory, erp, erpFailed: false };
  } catch {
    // 独立 ERP 来源失败不能让已获权客户目录消失，也不交付不完整的金额组合。
    return { directory, erp: null, erpFailed: true };
  }
}
