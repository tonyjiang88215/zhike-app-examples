import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { getCurrentUserErpSession } from './erp-api.js';
import { readErpCustomersById } from './business-view.js';
import { reader } from './project-workbench/read.js';
import { readProjectEconomics } from './project-economics.js';
import { reportProjectCode } from './project-report-xlsx.js';
import { financialAmount, financialId, financialRow } from './customer-financial-data.js';
import { forwardDate } from './customer-forward.js';
import type { OperatingEconomics, OperatingProjectEconomics } from '../shared/operating-economics.js';

/** 企企 ERP `basebi-api` 跨租户标准预置「项目利润」报表方案（Schema `LPJQHP501AR0002`），开箱即用无需人工配置。 */
export const DEFAULT_PROJECT_PROFIT_REPORT_ID = 'EXNMX562C4600CJ';
export const DEFAULT_REPORT_CURRENCY_CODE = 'CNY';
export const ECONOMICS_TTL = 86400;
const PRESET_EPOCH = 'preset-v1';
const MAX_ECONOMICS_PROJECTS = 500;
const ECONOMICS_BATCH_SIZE = 50;

type Job = {
  version: 2;
  context: string;
  epoch: string;
  run: string;
  ids: string[];
  cursor: number;
  status: 'running' | 'complete';
  capturedAt: string;
  expiresAt: string;
};

async function hash(value: unknown) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
    .map(v => v.toString(16).padStart(2, '0'))
    .join('');
}

/** 严格按当前成员身份与外部企企租户隔离利润报表缓存，严禁跨成员共享财务报表结果。 */
async function scope() {
  const actor = await getCurrentUserErpSession();
  const memberId = getCurrentUser().workspaceMemberId;
  const context = (await hash([
    actor.apiOrigin,
    actor.externalTenantId,
    memberId,
    actor.externalUserId,
    DEFAULT_PROJECT_PROFIT_REPORT_ID,
    PRESET_EPOCH,
  ])).slice(0, 40);
  return {
    actor,
    context,
    jobKey: `operating-economics-job-v2:${context}`,
  };
}
type Scope = Awaited<ReturnType<typeof scope>>;

async function readJob(s: Scope): Promise<Job | null> {
  const raw = await kv.get(s.jobKey);
  if (!raw) return null;
  let j: Job;
  try {
    j = JSON.parse(raw) as Job;
  } catch {
    return null;
  }
  if (
    !j ||
    j.version !== 2 ||
    j.context !== s.context ||
    j.epoch !== PRESET_EPOCH ||
    !Number.isFinite(Date.parse(j.expiresAt)) ||
    Date.parse(j.expiresAt) <= Date.now()
  ) {
    return null;
  }
  if (
    !Array.isArray(j.ids) ||
    j.ids.length > MAX_ECONOMICS_PROJECTS ||
    new Set(j.ids).size !== j.ids.length ||
    !Number.isSafeInteger(j.cursor) ||
    j.cursor < 0 ||
    j.cursor > j.ids.length ||
    !['running', 'complete'].includes(j.status)
  ) {
    return null;
  }
  j.ids.forEach(financialId);
  return j;
}

const partKey = (s: Scope, j: Job, index: number) =>
  `operating-economics-part-v2:${s.context}:${j.run}:${index}`;

async function catalog(s: Scope) {
  const seen = new Map<string, Record<string, unknown>>();
  const effectiveRows = await reader(s.actor.erp)(
    'Project',
    ['id', 'code', 'name', 'customerId', 'progressRate'],
    'billStatus = :status',
    { status: 'BillStatus.effective' },
  );
  for (const row of effectiveRows) {
    if (seen.size >= MAX_ECONOMICS_PROJECTS) break;
    seen.set(financialId(row.id), row);
  }
  if (seen.size < MAX_ECONOMICS_PROJECTS) {
    const closedRows = await reader(s.actor.erp)(
      'Project',
      ['id', 'code', 'name', 'customerId', 'progressRate'],
      'billStatus = :status',
      { status: 'BillStatus.closed' },
    );
    for (const row of closedRows) {
      if (seen.size >= MAX_ECONOMICS_PROJECTS) break;
      const id = financialId(row.id);
      if (!seen.has(id)) seen.set(id, row);
    }
  }
  return [...seen.values()];
}

async function attachCustomers(s: Scope, items: OperatingProjectEconomics[]) {
  const customerIds = [...new Set(items.map(p => p.customerId).filter((id): id is string => Boolean(id)))];
  const customers = await readErpCustomersById(customerIds, s.actor.erp);
  return items.map(p => {
    const customer = p.customerId ? customers.get(p.customerId) : undefined;
    return {
      ...p,
      accountId: customer ? customer.id : null,
      accountName: customer ? customer.name : null,
    };
  });
}

async function view(s: Scope, j: Job | null): Promise<OperatingEconomics> {
  const base: OperatingEconomics = {
    status: 'empty',
    epoch: PRESET_EPOCH,
    currencyCode: DEFAULT_REPORT_CURRENCY_CODE,
    capturedAt: null,
    expiresAt: null,
    completed: j?.cursor ?? 0,
    total: j?.ids.length ?? 0,
    items: [],
  };
  if (!j || j.status !== 'complete') return { ...base, status: j ? 'refreshing' : 'empty' };
  const items: OperatingProjectEconomics[] = [];
  for (let i = 0; i < j.ids.length; i += ECONOMICS_BATCH_SIZE) {
    const raw = await kv.get(partKey(s, j, i));
    if (!raw) return { ...base, status: 'empty' };
    const part = JSON.parse(raw) as OperatingProjectEconomics[];
    if (
      !Array.isArray(part) ||
      part.length !== Math.min(ECONOMICS_BATCH_SIZE, j.ids.length - i) ||
      part.some((p, n) => p.id !== j.ids[i + n])
    ) {
      return { ...base, status: 'empty' };
    }
    items.push(...part);
  }
  const current = new Map((await catalog(s)).map(p => [String(p.id), p]));
  if ([...current].some(([id, p]) => !items.some(item => item.id === id && item.code === p.code))) {
    return { ...base, status: 'empty' };
  }
  const visible = items
    .filter(p => current.get(p.id)?.code === p.code)
    .map(p => ({
      ...p,
      customerId: current.get(p.id)!.customerId ? financialId(current.get(p.id)!.customerId) : null,
    }));
  const output = await attachCustomers(s, visible);
  return { ...base, status: 'ready', capturedAt: j.capturedAt, expiresAt: j.expiresAt, items: output };
}

export async function readOperatingEconomics(): Promise<OperatingEconomics> {
  const s = await scope();
  return view(s, await readJob(s));
}

export async function refreshOperatingEconomics(): Promise<OperatingEconomics> {
  const s = await scope();
  let j = await readJob(s);
  if (j?.status === 'complete') {
    const cached = await view(s, j);
    if (cached.status === 'ready') return cached;
    j = null;
  }
  if (!j) {
    const ids = (await catalog(s)).map(p => financialId(p.id)).sort();
    const capturedAt = new Date().toISOString();
    j = {
      version: 2,
      context: s.context,
      epoch: PRESET_EPOCH,
      run: crypto.randomUUID(),
      ids,
      cursor: 0,
      status: ids.length === 0 ? 'complete' : 'running',
      capturedAt,
      expiresAt: new Date(Date.parse(capturedAt) + ECONOMICS_TTL * 1000).toISOString(),
    };
  }

  const ttlSeconds = () => Math.max(1, Math.floor((Date.parse(j!.expiresAt) - Date.now()) / 1000));
  const ids = j.ids.slice(j.cursor, j.cursor + ECONOMICS_BATCH_SIZE);
  if (ids.length) {
    const reportCriteriaJson = JSON.stringify([
      { fieldName: 'project.billStatusObject', operator: 'in', values: ['BillStatus.effective', 'BillStatus.closed'] },
      ...['includeSubmittedBill', 'containsInit', 'showSubProject'].map(fieldName => ({
        fieldName,
        operator: 'eq',
        values: [false],
      })),
    ]);
    const result = await readProjectEconomics(
      { projectIds: ids, reportDefinitionId: DEFAULT_PROJECT_PROFIT_REPORT_ID, reportCriteriaJson },
      { request: s.actor.erp, allowMissing: true, compact: true },
    );
    const report = financialRow(result.report);
    if (report.error) {
      const detailStr = JSON.stringify(report.details ?? '');
      const failureReason: OperatingEconomics['failureReason'] =
        detailStr.includes('report definition not found') || detailStr.includes('"0008"')
          ? 'report_not_found'
          : report.error === 'qiqi_object_access_denied' || report.status === 403
            ? 'report_access_denied'
            : 'report_failed';
      console.error('qiqi_operating_economics_report_failed', {
        reportDefinitionId: DEFAULT_PROJECT_PROFIT_REPORT_ID,
        failureReason,
        error: report.error,
        status: report.status,
        details: report.details,
      });
      return {
        status: 'not-configured',
        failureReason,
        epoch: PRESET_EPOCH,
        currencyCode: DEFAULT_REPORT_CURRENCY_CODE,
        capturedAt: null,
        expiresAt: null,
        completed: j.cursor,
        total: j.ids.length,
        items: [],
      };
    }
    const reports = report.projects as {
      projectCode: string;
      matchedRows: number;
      metrics: Record<string, unknown>;
      byName?: Record<string, { count: number; metrics: Record<string, unknown> }>;
    }[];
    const codeCounts = new Map<string, number>();
    for (const p of result.projects) {
      const code = reportProjectCode(p.code);
      codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
    }
    const part = result.projects.map(p => {
      const code = reportProjectCode(p.code);
      const name = String(p.name ?? code).trim();
      const entry = reports.find(r => r.projectCode === code);
      if (!entry) throw new Error('operating_economics_report_invalid');
      // 多组织下若同一批次存在重复项目编码，优先按唯一项目名称消歧；仍无法唯一归属时置空金额（严禁串账或补零）。
      const duplicatedInBatch = (codeCounts.get(code) ?? 0) > 1;
      const resolvedMetrics =
        !duplicatedInBatch && entry.matchedRows <= 1
          ? entry.metrics
          : entry.byName?.[name]?.count === 1
            ? entry.byName[name]!.metrics
            : {};
      const amount = (key: string) => (resolvedMetrics[key] === undefined ? null : financialAmount(resolvedMetrics[key]));
      const progress = p.progressRate;
      const stages = Array.isArray(p.stages) ? p.stages.map(financialRow) : [];
      const pending = stages
        .filter(stage => !stage.endDate && stage.statusId !== 'TaskStatus.done')
        .sort((a, b) =>
          String(forwardDate(a.planEndDate) ?? '9999').localeCompare(String(forwardDate(b.planEndDate) ?? '9999')),
        );
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
      const next =
        pending.find(stage => {
          const date = forwardDate(stage.planEndDate);
          return date !== null && date >= today;
        }) ?? pending[0];
      return {
        id: financialId(p.id),
        code,
        name: name || code,
        customerId: p.customerId ? financialId(p.customerId) : null,
        progressRate:
          typeof progress === 'number' && Number.isFinite(progress) && progress >= 0 && progress <= 1
            ? progress
            : null,
        plannedFinish: forwardDate(p.planEndDate),
        nextStage: next ? { name: String(next.name ?? ''), plannedFinish: forwardDate(next.planEndDate) } : null,
        income: amount('主营业务收入'),
        cost: amount('主营业务成本'),
        grossProfit: amount('毛利'),
        received: amount('收款'),
      };
    });
    const ordered = ids.map(id => part.find(p => p.id === id)!);
    if (ordered.some(p => !p)) throw new Error('operating_economics_report_invalid');
    const bytes = JSON.stringify(ordered);
    if (new TextEncoder().encode(bytes).length > 60 * 1024) throw new Error('operating_economics_cache_too_large');
    await kv.set(partKey(s, j, j.cursor), bytes, { ttlInSeconds: ttlSeconds() });
  }
  const cursor = Math.min(j.cursor + ECONOMICS_BATCH_SIZE, j.ids.length);
  const next: Job = {
    ...j,
    cursor,
    status: cursor === j.ids.length ? 'complete' : 'running',
  };
  await kv.set(s.jobKey, JSON.stringify(next), { ttlInSeconds: ttlSeconds() });
  return view(s, next);
}
