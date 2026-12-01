import { parseBusinessCurrency, parseBusinessDate } from '../business-data.js';
import type { readCustomerBusinessDataset } from '../business-view.js';

export const SNAPSHOT_FIELDS = {
  snapshot_key: 'text', batch_id: 'text', capture_id: 'text', kind: 'text', account_id: 'text', erp_customer_id: 'text', origin_key: 'text',
  entity_id: 'text', parent_id: 'text', project_id: 'text', bill_type_id: 'text', code: 'text', name: 'text', currency: 'text',
  amount: 'number', invoiced: 'number', received: 'number', outstanding: 'number', overdue: 'number',
  business_date: 'date', end_date: 'date', as_of: 'date', project_count: 'number', contract_count: 'number',
  captured_at: 'datetime', payload_hash: 'text', row_hash: 'text', row_count: 'number', plan_count: 'number',
} as const;
/** 合同 project_id 保留 ERP 原引用，parent_id 仅绑定已核验客户项目；计划 parent_id 绑定其合同。 */
export type SnapshotRow = Record<keyof typeof SNAPSHOT_FIELDS, string | number | null>;
export type BusinessDataset = Awaited<ReturnType<typeof readCustomerBusinessDataset>> & {
  /** 来自管理员已核验的客户编码映射；不把 ERP 内部 ID 当作可展示编码。 */
  customerCode?: string;
};
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_snapshot_value_invalid');
  return value as Record<string, unknown>;
};
export const snapshotId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Error('operating_snapshot_identity_invalid');
  return value;
};
function label(value: unknown, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || value.length > 500) throw new Error('operating_snapshot_value_invalid');
  return value.trim() || fallback;
}
const money = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value))) throw new Error('operating_snapshot_amount_invalid');
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > 1e12) throw new Error('operating_snapshot_amount_invalid');
  return round(number);
};
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const sum = (values: Array<string | number | null>): number | null => values.some(value => value === null) ? null : round(values.reduce<number>((total, value) => total + Number(value), 0));
const remainder = (amount: string | number | null, received: string | number | null) => amount === null || received === null ? null : round(Math.max(Number(amount) - Number(received), 0));
export async function snapshotHash(value: unknown) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}
const sorted = (rows: SnapshotRow[]) => [...rows].sort((a, b) => a.snapshot_key! < b.snapshot_key! ? -1 : a.snapshot_key === b.snapshot_key ? 0 : 1);
export function validateSnapshotRow(value: unknown): SnapshotRow {
  const raw = object(value), fields = Object.keys(SNAPSHOT_FIELDS), row = {} as SnapshotRow;
  if (Object.keys(raw).length !== fields.length || fields.some(key => !Object.hasOwn(raw, key))) throw new Error('operating_snapshot_row_invalid');
  for (const [key, type] of Object.entries(SNAPSHOT_FIELDS)) {
    const field = key as keyof SnapshotRow, cell = raw[key];
    if (cell === null) { row[field] = null; continue; }
    // 与正式 External Data 的 number/Text/date/datetime 归一化合同一致，字段顺序固定。
    if (type === 'number') { row[field] = money(cell); continue; }
    if (typeof cell !== 'string' || cell.length > 500) throw new Error('operating_snapshot_row_invalid');
    if (type === 'date') { row[field] = parseBusinessDate(cell, 'operating_snapshot_date_invalid'); continue; }
    if (type === 'datetime') {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(cell) || !Number.isFinite(Date.parse(cell))) throw new Error('operating_snapshot_date_invalid');
      row[field] = new Date(cell).toISOString(); continue;
    }
    row[field] = cell.trim() || null;
  }
  for (const key of ['batch_id', 'capture_id', 'account_id', 'erp_customer_id', 'origin_key', 'entity_id'] as const) snapshotId(row[key]);
  if (!['customer', 'project', 'contract', 'settlement'].includes(String(row.kind)) || row.snapshot_key !== `${row.batch_id}:${row.account_id}:${row.capture_id}:${row.kind}:${row.entity_id}`) throw new Error('operating_snapshot_row_invalid');
  if (!row.as_of || !row.captured_at || !row.name) throw new Error('operating_snapshot_row_invalid');
  return row as SnapshotRow;
}
async function rowHash(row: SnapshotRow) { return snapshotHash(Object.entries(validateSnapshotRow(row)).filter(([key]) => !['payload_hash', 'row_hash'].includes(key))); }
export async function verifySnapshotRow(value: unknown) {
  const row = validateSnapshotRow(value);
  if (row.row_hash !== await rowHash(row)) throw new Error('operating_snapshot_row_verification_failed');
  return row;
}

/** 独立结构化快照：缺失金额保留 null，包含零金额合同与无合同项目，资金状态不当生命周期阶段。 */
export async function buildSnapshotRows(data: BusinessDataset, input: { batchId: string; captureId: string; originKey: string; capturedAt: string }): Promise<SnapshotRow[]> {
  const accountId = snapshotId(data.recordId), customerId = snapshotId(data.erpCustomer.id);
  const asOf = parseBusinessDate(input.capturedAt, 'operating_snapshot_date_invalid')!;
  const base = Object.fromEntries(Object.keys(SNAPSHOT_FIELDS).map(key => [key, null])) as SnapshotRow;
  Object.assign(base, { batch_id: snapshotId(input.batchId), capture_id: snapshotId(input.captureId), account_id: accountId, erp_customer_id: customerId, origin_key: snapshotId(input.originKey), as_of: asOf, captured_at: input.capturedAt });
  const make = (kind: string, id: string, cells: Partial<SnapshotRow>): SnapshotRow => ({ ...base, kind, entity_id: snapshotId(id), snapshot_key: `${input.batchId}:${accountId}:${input.captureId}:${kind}:${id}`, ...cells });
  const projects = new Map<string, { raw: Record<string, unknown>; row: SnapshotRow }>();
  for (const value of data.projects) {
    const raw = object(value), id = snapshotId(raw.id);
    if (snapshotId(raw.customerId) !== customerId || projects.has(id)) throw new Error('operating_snapshot_project_invalid');
    projects.set(id, { raw, row: make('project', id, { code: label(raw.code) || null, name: label(raw.name, '未命名项目'), bill_type_id: label(raw.billTypeId) || null }) });
  }
  const contracts: SnapshotRow[] = [], plans: SnapshotRow[] = [], seen = new Set<string>(), currencies = new Set<string>();
  for (const value of data.contracts) {
    const raw = object(value), id = snapshotId(raw.id);
    if (snapshotId(raw.customerId) !== customerId || seen.has(id)) throw new Error('operating_snapshot_contract_invalid');
    seen.add(id);
    if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(raw.billStatus))) continue;
    const projectId = raw.projectId == null || raw.projectId === '' ? null : snapshotId(raw.projectId);
    const project = projectId ? projects.get(projectId) : undefined;
    if (project) {
      const projectOrg = label(project.raw.financialOrgId), contractOrg = label(raw.projectOrgId);
      if (!!projectOrg !== !!contractOrg) throw new Error('qiqi_business_organization_scope_invalid');
      if (projectOrg !== contractOrg) continue;
    }
    const currency = parseBusinessCurrency(raw.currency).code; currencies.add(currency);
    const amount = money(raw.originAmount), received = money(raw.originReceiptAmount), invoiced = money(raw.originInvoiceAmount);
    const outstanding = remainder(amount, received);
    const contract = make('contract', id, { project_id: projectId, parent_id: project ? projectId : null, code: label(raw.code) || null, name: label(raw.name, label(raw.code, '未命名合同')), bill_type_id: label(raw.billTypeId) || null, currency, amount, received, invoiced, outstanding, end_date: parseBusinessDate(raw.endDate, 'operating_snapshot_date_invalid') });
    if (!Object.hasOwn(project ? project.raw : raw, project ? 'contractSettlementItems' : 'arContractSettlementItems')) throw new Error('operating_snapshot_plan_field_unavailable');
    const planValues = project ? project.raw.contractSettlementItems : raw.arContractSettlementItems;
    if (planValues != null && !Array.isArray(planValues)) throw new Error('operating_snapshot_plan_invalid');
    const ownPlans: SnapshotRow[] = [];
    for (const planValue of (planValues ?? []) as unknown[]) {
      const plan = object(planValue);
      if (project ? plan.contractId !== id : plan.contractId != null && plan.contractId !== id) { if (project) continue; throw new Error('operating_snapshot_plan_invalid'); }
      if (project && plan.projectId != null && plan.projectId !== projectId) throw new Error('operating_snapshot_plan_invalid');
      const planId = snapshotId(plan.id), date = parseBusinessDate(plan.settlementDate, 'operating_snapshot_date_invalid');
      const planAmount = money(plan.originAmount), planReceived = money(plan.originReceiptAmount), remaining = remainder(planAmount, planReceived);
      const row = make('settlement', planId, { parent_id: id, project_id: projectId, name: `${contract.name} · 收款计划`, currency, amount: planAmount, received: planReceived, outstanding: remaining, business_date: date, overdue: date && date < asOf ? remaining : date ? 0 : null });
      ownPlans.push(row);
    }
    const relevant = ownPlans.filter(plan => plan.overdue === null || Number(plan.overdue) > 0);
    const overduePlans = sum(relevant.map(plan => plan.overdue));
    contract.overdue = outstanding === null || overduePlans === null ? null : Math.min(outstanding, overduePlans);
    const dueDates = ownPlans.filter(plan => plan.outstanding !== null && Number(plan.outstanding) > 0 && plan.business_date).map(plan => String(plan.business_date)).sort();
    contract.business_date = dueDates[0] ?? null;
    contract.plan_count = ownPlans.length;
    contracts.push(contract); plans.push(...ownPlans);
  }
  if (currencies.size > 1) throw new Error('qiqi_business_multi_currency_unsupported');
  const currency = [...currencies][0] ?? 'CNY';
  const projectRows = [...projects.values()].map(({ row }) => {
    const own = contracts.filter(contract => contract.parent_id === row.entity_id);
    return { ...row, currency, contract_count: own.length, plan_count: own.reduce((total, contract) => total + Number(contract.plan_count), 0), amount: sum(own.map(c => c.amount)), received: sum(own.map(c => c.received)), invoiced: sum(own.map(c => c.invoiced)), outstanding: sum(own.map(c => c.outstanding)), overdue: sum(own.map(c => c.overdue)) };
  });
  const dates = contracts.filter(contract => contract.outstanding !== null && Number(contract.outstanding) > 0 && contract.business_date).map(contract => String(contract.business_date)).sort();
  const summary = make('customer', customerId, { code: label(data.customerCode) || null, name: label(data.accountName, data.erpCustomer.name), currency, project_count: projects.size, contract_count: contracts.length, plan_count: plans.length, amount: sum(contracts.map(c => c.amount)), invoiced: sum(contracts.map(c => c.invoiced)), received: sum(contracts.map(c => c.received)), outstanding: sum(contracts.map(c => c.outstanding)), overdue: sum(contracts.map(c => c.overdue)), business_date: dates[0] ?? null });
  const rows = sorted([summary, ...projectRows, ...contracts, ...plans]).map(validateSnapshotRow);
  if (new Set(rows.map(row => row.snapshot_key)).size !== rows.length || rows.length > 20000) throw new Error('operating_snapshot_row_conflict');
  const header = rows.find(row => row.kind === 'customer')!;
  header.row_count = rows.length;
  for (const row of rows) row.row_hash = await rowHash(row);
  header.payload_hash = await snapshotHash(rows.map(row => ({ ...row, payload_hash: null })));
  return rows;
}

/** 独立回读必须涵盖全部行，客户 header 的 hash 不参与自身 hash。 */
export async function verifySnapshotRows(rows: SnapshotRow[], scope: { batchId: string; captureId: string; accountId: string; originKey: string }) {
  const validated = sorted(await Promise.all(rows.map(verifySnapshotRow)));
  const headers = validated.filter(row => row.kind === 'customer');
  if (headers.length !== 1 || headers[0]!.row_count !== validated.length || new Set(validated.map(row => row.snapshot_key)).size !== validated.length
    || validated.some(row => row.batch_id !== scope.batchId || row.capture_id !== scope.captureId || row.account_id !== scope.accountId || row.origin_key !== scope.originKey || row.erp_customer_id !== headers[0]!.erp_customer_id || row.captured_at !== headers[0]!.captured_at || row.as_of !== headers[0]!.as_of)
    || headers[0]!.payload_hash !== await snapshotHash(validated.map(row => ({ ...row, payload_hash: null })))) throw new Error('operating_snapshot_verification_failed');
  const projectIds = new Set(validated.filter(row => row.kind === 'project').map(row => row.entity_id));
  const contracts = new Map(validated.filter(row => row.kind === 'contract').map(row => [row.entity_id, row]));
  if (headers[0]!.project_count !== projectIds.size || headers[0]!.contract_count !== contracts.size
    || validated.some(row => row.kind === 'contract' && (row.parent_id !== null ? row.parent_id !== row.project_id || !projectIds.has(row.parent_id) : row.project_id !== null && projectIds.has(row.project_id))
      || row.kind === 'settlement' && (!contracts.has(row.parent_id) || contracts.get(row.parent_id)!.project_id !== row.project_id))) throw new Error('operating_snapshot_relation_invalid');
  return validated;
}
