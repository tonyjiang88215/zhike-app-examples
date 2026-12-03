export function operatingObservationDate(instant: Date = new Date()): string {
  return instant.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
}
import type { OperatingEconomics, OperatingProjectEconomics } from './operating-economics.js';

export type OperatingQuery = {
  view: 'overview' | 'profit' | 'delivery' | 'receivables';
  /** 缺省全局；accountId 在 ERX 下直接对应企企 ERP Customer.id，与 projectId 互斥。 */
  accountId?: string;
  projectId?: string;
  groupBy?: 'customer' | 'project';
  metric?: 'income' | 'cost' | 'grossProfit' | 'received';
  direction?: 'asc' | 'desc';
  onlyLoss?: boolean;
  independentOnly?: boolean;
  offset?: number;
  snapshot?: string;
};

export type AnalysisMetric = {
  key: string;
  label: string;
  value?: number;
  unit: string;
  knownSubtotal?: number;
  knownCount: number;
  missingCount: number;
};

export type AnalysisRow = {
  kind: 'project' | 'customer' | 'independent';
  id: string;
  name: string;
  accountId?: string;
  accountName?: string;
  code?: string;
  income?: number;
  cost?: number;
  grossProfit?: number;
  received?: number;
  progressRate?: number;
  plannedFinish?: string;
  projectCount?: number;
  value?: number;
  share?: number;
  knownValue?: number;
  missingValueCount?: number;
  note?: string;
};

export type AnalysisSignal = { kind: string; label: string; value: number; unit: string; ids: string[]; basis: string };
export type AnalysisSource = { id: string; label: string; text: string; objectSlug?: string; recordId?: string };
export type OperatingAnalysis = {
  type: 'operating-analysis-v1';
  query: OperatingQuery;
  view: OperatingQuery['view'];
  scope: string;
  accountId?: string;
  projectId?: string;
  status: OperatingEconomics['status'];
  readAt: string;
  asOfDate: string;
  capturedAt?: string;
  expiresAt?: string;
  snapshot?: string;
  currencyCode: string;
  projectCount: number;
  independentProjectCount: number;
  metrics: AnalysisMetric[];
  rows: AnalysisRow[];
  totalRows: number;
  offset: number;
  nextOffset?: number;
  signals: AnalysisSignal[];
  sources: AnalysisSource[];
  notes: string[];
};

export function parseOperatingQuery(input: unknown): OperatingQuery {
  const r = typeof input === 'string' ? JSON.parse(input) : input;
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('operating_analysis_input_invalid');
  const keys = ['view', 'accountId', 'projectId', 'groupBy', 'metric', 'direction', 'onlyLoss', 'independentOnly', 'offset', 'snapshot'];
  if (Object.keys(r).some(k => !keys.includes(k)) || !['overview', 'profit', 'delivery', 'receivables'].includes(r.view)) {
    throw new Error('operating_analysis_input_invalid');
  }
  for (const key of ['accountId', 'projectId']) {
    if (r[key] !== undefined && (typeof r[key] !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(r[key]))) {
      throw new Error('operating_analysis_scope_invalid');
    }
  }
  if ((r.accountId && r.projectId) || (r.independentOnly && r.accountId)) throw new Error('operating_analysis_scope_invalid');
  for (const [key, values] of [['groupBy', ['customer', 'project']], ['metric', ['income', 'cost', 'grossProfit', 'received']], ['direction', ['asc', 'desc']]] as const) {
    if (r[key] !== undefined && !values.includes(r[key] as never)) throw new Error('operating_analysis_input_invalid');
  }
  for (const key of ['onlyLoss', 'independentOnly']) {
    if (r[key] !== undefined && typeof r[key] !== 'boolean') throw new Error('operating_analysis_input_invalid');
  }
  if (r.offset !== undefined && (!Number.isSafeInteger(r.offset) || r.offset < 0 || r.offset > 5000 || r.offset % 12)) {
    throw new Error('operating_analysis_offset_invalid');
  }
  if (r.snapshot !== undefined && (typeof r.snapshot !== 'string' || !r.snapshot || r.snapshot.length > 200)) {
    throw new Error('operating_analysis_snapshot_invalid');
  }
  if ((r.projectId || r.independentOnly || r.onlyLoss || r.groupBy || r.metric || r.direction) && r.view === 'receivables') {
    throw new Error('operating_analysis_scope_invalid');
  }
  return r as OperatingQuery;
}

export const rounded = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function metric(key: string, label: string, values: (number | null | undefined)[], unit: string): AnalysisMetric {
  const known = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const sum = rounded(known.reduce((a, b) => a + b, 0)), missingCount = values.length - known.length;
  return { key, label, unit, knownCount: known.length, missingCount, ...(known.length ? { knownSubtotal: sum, ...(!missingCount ? { value: sum } : {}) } : {}) };
}

export function windowRows(result: OperatingAnalysis, rows: AnalysisRow[], offset: number) {
  if (offset && offset >= rows.length) throw new Error('operating_analysis_offset_invalid');
  const { nextOffset: _, ...base } = result;
  return { ...base, rows: rows.slice(offset, offset + 12), totalRows: rows.length, offset, ...(offset + 12 < rows.length ? { nextOffset: offset + 12 } : {}) };
}

export function analyzeEconomics(state: OperatingEconomics, raw: OperatingQuery, today: string): OperatingAnalysis {
  const q = parseOperatingQuery(raw);
  let fingerprint = 2166136261;
  for (const ch of JSON.stringify(state.items.map(p => [p.id, p.code, p.accountId ?? null, p.customerId]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))) {
    fingerprint = Math.imul(fingerprint ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  const snapshot = state.capturedAt && state.epoch ? `${state.epoch}:${state.capturedAt}:${fingerprint.toString(16)}` : undefined;
  if (q.snapshot && q.snapshot !== snapshot) throw new Error('operating_analysis_snapshot_changed');
  const projects = state.items.filter(p => (!q.accountId || p.accountId === q.accountId) && (!q.projectId || p.id === q.projectId) && (!q.independentOnly || !p.accountId));
  if (state.status === 'ready' && q.projectId && !projects.length) throw new Error('operating_analysis_scope_unavailable');
  const result: OperatingAnalysis = {
    type: 'operating-analysis-v1',
    query: q,
    view: q.view,
    scope: q.projectId ? (projects[0]?.name ?? '当前项目') : q.accountId ? (projects[0]?.accountName ?? '当前客户') : q.independentOnly ? '未关联客户的项目' : '全部可读客户与项目',
    ...(q.accountId ? { accountId: q.accountId } : {}),
    ...(q.projectId ? { projectId: q.projectId } : {}),
    status: state.status,
    readAt: new Date().toISOString(),
    asOfDate: today,
    ...(state.capturedAt ? { capturedAt: state.capturedAt } : {}),
    ...(state.expiresAt ? { expiresAt: state.expiresAt } : {}),
    ...(snapshot ? { snapshot } : {}),
    currencyCode: state.currencyCode,
    projectCount: projects.length,
    independentProjectCount: projects.filter(p => !p.accountId).length,
    metrics: [],
    rows: [],
    totalRows: 0,
    offset: q.offset ?? 0,
    signals: [],
    sources: [],
    notes: [],
  };
  if (state.status !== 'ready') {
    return { ...result, notes: ['项目经营数据尚未就绪，不能据此判断收入、成本或毛利为零。返回工作台可查看已有批量刷新进度。'] };
  }
  result.metrics = ([['income', '已入账收入'], ['cost', '已入账成本'], ['grossProfit', '报表毛利'], ['received', '报表收款']] as const)
    .map(([key, label]) => metric(key, label, projects.map(p => p[key]), state.currencyCode));
  const losses = projects.filter(p => p.grossProfit !== null && p.grossProfit < 0);
  const positive = projects.filter(p => p.grossProfit !== null && p.grossProfit > 0).sort((a, b) => b.grossProfit! - a.grossProfit!);
  const profitPool = rounded(positive.reduce((n, p) => n + p.grossProfit!, 0));
  const lossPool = rounded(-losses.reduce((n, p) => n + p.grossProfit!, 0));
  if (losses.length) result.signals.push({ kind: 'loss', label: '亏损项目对已知毛利的拖累', value: lossPool, unit: state.currencyCode, ids: losses.map(p => p.id), basis: `${losses.length}个报表毛利为负的项目；客户净盈利不会掩盖其中的亏损项目。` });
  if (positive.length > 1) result.signals.push({ kind: 'concentration', label: '前三个盈利项目占已知正毛利', value: rounded(positive.slice(0, 3).reduce((n, p) => n + p.grossProfit!, 0) / profitPool * 100), unit: '%', ids: positive.slice(0, 3).map(p => p.id), basis: `分母是已知盈利项目正毛利之和${profitPool}，不是净毛利；未知毛利不进入分母。不据此直接判断经营安全。` });
  if (positive.length > 1) result.signals.push({ kind: 'top-profit-share', label: '最大盈利项目占已知正毛利', value: rounded(positive[0]!.grossProfit! / profitPool * 100), unit: '%', ids: [positive[0]!.id], basis: '仅收益结构集中度，不据此断言抗风险能力或未来损失。' });
  if (losses.length > 1) {
    const largest = [...losses].sort((a, b) => a.grossProfit! - b.grossProfit!)[0]!;
    result.signals.push({ kind: 'largest-loss-share', label: '最大亏损项目占已知亏损拖累', value: rounded(-largest.grossProfit! / lossPool * 100), unit: '%', ids: [largest.id], basis: '负毛利绝对值池内的数值贡献，不解释造成亏损的业务原因。' });
  }
  const late = projects.filter(p => p.progressRate !== null && p.progressRate < 1 && p.plannedFinish && p.plannedFinish < today);
  if (late.length) result.signals.push({ kind: 'late', label: '未完成且超过项目原计划结束', value: late.length, unit: '个', ids: late.map(p => p.id), basis: '按ERP项目进度率小于100%和项目原计划结束判断；不表示已违反重新确认的交付承诺。' });
  const cashCheck = projects.filter(p => p.progressRate !== null && p.progressRate >= 0.8 && p.received === 0);
  if (cashCheck.length && q.view === 'delivery') result.signals.push({ kind: 'cash-check', label: '交付推进且报表收款为零，需核对付款安排', value: cashCheck.length, unit: '个', ids: cashCheck.map(p => p.id), basis: '仅交叉核对线索；未核验合同付款条件，不称逾期或交付导致回款问题。' });
  const key = q.metric ?? 'grossProfit', direction = q.direction ?? (q.onlyLoss ? 'asc' : 'desc');
  let rows: AnalysisRow[] = projects.map(p => ({
    kind: p.accountId ? 'project' : 'independent',
    id: p.id,
    name: p.name,
    code: p.code,
    ...(p.accountId ? { accountId: p.accountId, accountName: p.accountName ?? undefined } : {}),
    ...Object.fromEntries((['income', 'cost', 'grossProfit', 'received', 'progressRate'] as const).filter(k => p[k] !== null).map(k => [k, p[k]])),
    ...(p.plannedFinish ? { plannedFinish: p.plannedFinish } : {}),
  }));
  if (q.groupBy === 'customer') {
    const groups = new Map<string, OperatingProjectEconomics[]>();
    for (const p of projects) {
      const id = p.accountId ?? `independent:${p.id}`;
      groups.set(id, [...(groups.get(id) ?? []), p]);
    }
    rows = [...groups.values()].map(ps => {
      const p = ps[0]!;
      if (!p.accountId) return rows.find(r => r.id === p.id)!;
      const selected = metric(key, key, ps.map(item => item[key]), state.currencyCode);
      return {
        kind: 'customer' as const,
        id: p.accountId,
        name: p.accountName ?? p.accountId,
        accountId: p.accountId,
        projectCount: ps.length,
        ...Object.fromEntries((['income', 'cost', 'grossProfit', 'received'] as const).flatMap(k => {
          const m = metric(k, k, ps.map(item => item[k]), state.currencyCode);
          return m.value === undefined ? [] : [[k, m.value]];
        })),
        ...(selected.missingCount
          ? {
              knownValue: selected.knownSubtotal,
              missingValueCount: selected.missingCount,
              note: `当前指标有${selected.missingCount}个关联项目未提供。knownValue为已知小计，用于已知贡献排序，不能当作完整客户总额。`,
            }
          : {}),
      };
    });
  }
  if (q.onlyLoss) rows = rows.filter(r => r.grossProfit !== undefined && r.grossProfit < 0);
  rows.sort((a, b) => {
    const av = a[key] ?? a.knownValue, bv = b[key] ?? b.knownValue;
    return av === undefined ? (bv === undefined ? a.id.localeCompare(b.id) : 1) : bv === undefined ? -1 : (direction === 'asc' ? av - bv : bv - av) || a.id.localeCompare(b.id);
  });
  if (q.view === 'delivery') rows.sort((a, b) => String(a.plannedFinish ?? '9999').localeCompare(String(b.plannedFinish ?? '9999')) || a.id.localeCompare(b.id));
  const rowPositive = rows.reduce((n, r) => n + Math.max(0, r[key] ?? r.knownValue ?? 0), 0);
  const rowNegative = rows.reduce((n, r) => n + Math.abs(Math.min(0, r[key] ?? r.knownValue ?? 0)), 0);
  rows = rows.map(r => {
    const known = r[key] ?? r.knownValue;
    return {
      ...r,
      ...(r[key] === undefined ? {} : { value: r[key] }),
      ...(known === undefined ? {} : known > 0 && rowPositive > 0 ? { share: rounded(known / rowPositive * 100) } : known < 0 && rowNegative > 0 ? { share: rounded(Math.abs(known) / rowNegative * 100) } : {}),
    };
  });
  for (const signal of result.signals) {
    const names = signal.ids.slice(0, 6).map(id => projects.find(p => p.id === id)?.name).filter((n): n is string => !!n);
    if (names.length) signal.basis += ` 相关项目：${names.map(n => n.slice(0, 80)).join('、')}。`;
  }
  result.notes = [
    ...(q.onlyLoss ? ['只展示亏损行；上方指标仍覆盖所选对象全部项目，亏损合计见亏损拖累信号。'] : []),
    `金额单位为${state.currencyCode}元，毛利直接读取报表；不保证等于所列收入减成本。`,
    '贡献占比按当前筛选与分组的已知正值池或负值池分别计算；客户总额未知时按knownValue已知小计排序并标注，不能当完整财务排名。指标总计覆盖整个范围，不随明细分页变化。',
    '进度是ERP项目进度率，不平均为客户或全局完成率。项目缓存有效一周；不是实时财务，也不支持据当前累计值推导历史趋势。',
    '未关联客户的项目包含ERP未绑定客户及当前成员不可见对应客户档案的项目，不按名称猜测归属。',
  ];
  result.sources = [{ id: 'project-profit-report', label: '项目利润报表与项目进度', text: `本次${projects.length}个当前获权项目；报表时间${state.capturedAt}；观察日${today}。按企企项目稳定ID与ERP客户ID关联。` }];
  return windowRows(result, rows, q.offset ?? 0);
}
