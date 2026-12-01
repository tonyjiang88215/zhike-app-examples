import { getSetting } from '@77-zhike/app-sdk/server';
import { getRecord, type WorkspaceRecord } from '../zhike-open-api.js';
import { SNAPSHOT_SETTING, parseSnapshotState, readSnapshotRows, readSnapshotPage, type SnapshotBatch } from './snapshot-store.js';
import { verifySnapshotRow, SNAPSHOT_FIELDS, type SnapshotRow } from './snapshot-model.js';
import type { ErpCustomerSnapshot } from './erp-source.js';
import type { ErpProjectSnapshot } from './project-source.js';
import { snapshotSourceAdapter } from './snapshot-source.js';

/** 首页只查询客户 header，不读取项目、合同、计划或 ERP；活动 capture 防止混入迟到候选。 */
export async function readSnapshotMap(accounts: WorkspaceRecord[], supplied?: unknown) {
  const state = parseSnapshotState(supplied === undefined ? (await getSetting(SNAPSHOT_SETTING)).value : supplied);
  if (!state.sourceId) return null;
  const active = state.active ?? state.previous;
  // 首次准备新来源时继续读既有 ERP 快照；切换来源时继续读上一完整批次。
  if (!active) return null;
  const allowed = new Set(accounts.map(account => account.recordId)), found = new Set<string>();
  const source = snapshotSourceAdapter();
  const items: ErpCustomerSnapshot[] = [], cursors = new Set<string>(); let cursor: string | undefined, revision: number | undefined, schema: string | undefined;
  do {
    const page = await source.query(active.sourceId, { fields: Object.keys(SNAPSHOT_FIELDS), filters: [{ field: 'batch_id', operator: 'eq', value: active.id }, { field: 'kind', operator: 'eq', value: 'customer' }], limit: 100, ...(cursor ? { cursor } : {}) });
    if (page.sourceId !== active.sourceId || !Number.isSafeInteger(page.dataRevision) || page.dataRevision < 1 || !page.schemaHash || !Array.isArray(page.items)
      || revision !== undefined && (revision !== page.dataRevision || schema !== page.schemaHash) || !Array.isArray(page.fields)
      || Object.entries(SNAPSHOT_FIELDS).some(([key, type]) => page.fields.find(field => field.fieldSlug === key)?.valueType !== type)) throw new Error('operating_snapshot_source_changed');
    revision = page.dataRevision; schema = page.schemaHash;
    for (const record of page.items) {
      const row = await verifySnapshotRow(record.values), id = String(row.account_id), capture = active.captures[id];
      if (record.revision !== revision || row.batch_id !== active.id || row.kind !== 'customer' || row.origin_key !== active.originKey) throw new Error('operating_snapshot_scope_invalid');
      if (!capture || row.capture_id !== capture.id || !allowed.has(id)) continue;
      if (capture.hash !== row.payload_hash || capture.count !== row.row_count || found.has(id)) throw new Error('operating_snapshot_verification_failed');
      found.add(id); items.push(customerSnapshot(row, record.recordId));
    }
    if (found.size > 100 || page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor))) throw new Error('operating_snapshot_cursor_invalid');
    if (page.nextCursor) cursors.add(page.nextCursor); cursor = page.nextCursor ?? undefined;
  } while (cursor);
  if (Object.keys(active.captures).some(id => allowed.has(id) && !found.has(id))) throw new Error('operating_snapshot_missing_customer');
  return { status: 'ready' as const, sourceId: active.sourceId, schemaHash: schema!, dataRevision: revision!, items,
    accountCount: accounts.length, mappedCount: Object.keys(active.captures).filter(id => allowed.has(id)).length, readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
}
function number(value: string | number | null) { return typeof value === 'number' ? value : null; }
function customerSnapshot(row: SnapshotRow, recordId: string): ErpCustomerSnapshot {
  // 当前组合地图使用人民币口径。其他原币完整保存并可看明细，不能混入人民币总额。
  const cny = row.currency === 'CNY';
  return { accountId: String(row.account_id), recordId, amountBasis: 'contract-outstanding', currencyCode: String(row.currency), customerCode: row.code ? String(row.code) : null, customerName: String(row.name), snapshotDate: String(row.as_of), scope: '当前获授权客户的企企正式应收合同与项目',
    contractGross: cny ? number(row.amount) : null, contractNet: null, received: cny ? number(row.received) : null, outstanding: cny ? number(row.outstanding) : null,
    overdueReceivables: cny ? number(row.overdue) : null, payable: null, labor: null, expenses: null, allocatedExpenses: null,
    projectCount: number(row.project_count), activeProjects: null, closedProjects: null, overdueProjects: null, contractStatus: null, contractExpiresAt: null,
    coverage: '财务数据按来源时点；客户成果与经营判断分别核验。', profitBoundary: '不包含完整收入成本口径，不据此计算利润。' };
}
async function prepareSnapshotScope(recordId: string) {
  const [account, setting] = await Promise.all([getRecord('accounts', recordId), getSetting(SNAPSHOT_SETTING)]);
  if (account.objectSlug !== 'accounts' || account.recordId !== recordId) throw new Error('operating_snapshot_account_mismatch');
  const state = parseSnapshotState(setting.value);
  if (!state.sourceId) return null;
  const active = state.active ?? state.previous;
  if (!active) return null;
  const capture = active.captures[recordId];
  if (!capture) throw new Error('operating_snapshot_customer_not_prepared');
  const scope = { batchId: active.id, accountId: recordId, captureId: capture.id, originKey: active.originKey };
  const source = snapshotSourceAdapter();
  return { active, scope, capture, query: source.query };
}
async function snapshotHeader(context: NonNullable<Awaited<ReturnType<typeof prepareSnapshotScope>>>) {
  const headers = await readSnapshotRows(context.query, context.active.sourceId, { ...context.scope, kind: 'customer' });
  if (headers.length !== 1 || headers[0]!.payload_hash !== context.capture.hash || headers[0]!.row_count !== context.capture.count) throw new Error('operating_snapshot_capture_changed');
  return headers[0]!;
}
export async function snapshotCustomerScope(recordId: string) {
  const context = await prepareSnapshotScope(recordId);
  if (!context) return null;
  return { ...context, header: await snapshotHeader(context) };
}
export async function readSnapshotCustomer(recordId: string) {
  const context = await snapshotCustomerScope(recordId);
  if (!context) return null;
  const rows = await readSnapshotRows(context.query, context.active.sourceId, { ...context.scope, kind: 'project' });
  if (rows.length !== context.header.project_count) throw new Error('operating_snapshot_project_incomplete');
  return { active: context.active, rows };
}
export async function snapshotProjectScope(recordId: string, projectId: string) {
  const context = await prepareSnapshotScope(recordId);
  if (!context) return null;
  // 同一活动 capture 下的 header 与精确项目互不依赖；两项核验均通过后才能展示。
  const [header, projects] = await Promise.all([snapshotHeader(context), readSnapshotRows(context.query, context.active.sourceId, { ...context.scope, kind: 'project', entityId: projectId })]);
  if (projects.length !== 1) throw new Error('operating_snapshot_project_unavailable');
  return { ...context, header, project: projects[0]! };
}
export { readSnapshotPage };
export function snapshotProjects(active: SnapshotBatch, rows: SnapshotRow[]) {
  const items: ErpProjectSnapshot[] = rows.filter(row => row.kind === 'project').map(row => ({
    recordId: String(row.entity_id), originKey: active.originKey, snapshotBatchId: active.id, currency: String(row.currency), customerRecordId: String(row.account_id), customerCode: String(row.erp_customer_id), projectCode: row.code ? String(row.code) : null, projectName: String(row.name),
    category: null, ownerDepartment: null, ownerUser: null, plannedStart: null, plannedEnd: null, documentStatus: null, businessStatus: null, riskLevel: null,
    contractAmount: number(row.amount), income: null, dynamicCost: null, grossProfit: null, grossMargin: null, precision: null,
    receivedAmount: number(row.received), invoicedAmount: number(row.invoiced), outstandingAmount: number(row.outstanding), overdueAmount: number(row.overdue),
    snapshotDate: String(row.as_of), scope: '本项目关联的正式应收合同', profitBoundary: '合同资金不代表服务收入或项目利润。',
  }));
  return { status: 'ready' as const, sourceId: active.sourceId, items };
}
