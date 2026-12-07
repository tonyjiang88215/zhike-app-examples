import { reportInput, reportSectionKeys, type ReportPacket, type ReportResearch, type ReportSectionKey } from '../shared/operating-report.js';
import { rounded, type AnalysisRow } from '../shared/operating-analysis.js';

/** offset为筛选、排序后行偏移；不改变计算分母，汇总始终覆盖完整筛选集。 */
export type DataDrill = {
  section: ReportSectionKey;
  accountId?: string;
  objectId?: string;
  cohort: 'all' | 'positive' | 'loss' | 'past-plan' | 'unknown';
  offset: number;
};
export type ResearchRead = { query: DataDrill; result: ReportResearch };

const text = (v: unknown, max = 4096) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error('report_business_text_invalid');
  return v;
};

function inScope(packet: ReportPacket, accountId: string) {
  return packet.accountId === accountId || Object.values(packet.tables).some(t => t.rows.some(r => r.accountId === accountId || (r.kind === 'customer' && r.id === accountId)));
}

export function parseDataDrill(raw: unknown): DataDrill {
  const r = reportInput(raw, ['section', 'accountId', 'objectId', 'cohort', 'offset']);
  if (!reportSectionKeys.includes(r.section as ReportSectionKey) || !['all', 'positive', 'loss', 'past-plan', 'unknown'].includes(String(r.cohort ?? 'all'))) {
    throw new Error('report_drill_invalid');
  }
  const cohort = (r.cohort ?? 'all') as DataDrill['cohort'];
  if ((['positive', 'loss'].includes(cohort) && r.section !== 'profit') || (cohort === 'past-plan' && r.section !== 'delivery')) {
    throw new Error('report_drill_cohort_invalid');
  }
  const offset = r.offset ?? 0;
  if (!Number.isInteger(offset) || Number(offset) < 0 || Number(offset) > 1200) throw new Error('report_drill_offset_invalid');
  return {
    section: r.section as ReportSectionKey,
    cohort,
    offset: Number(offset),
    ...(r.accountId === undefined ? {} : { accountId: text(r.accountId, 200) }),
    ...(r.objectId === undefined ? {} : { objectId: text(r.objectId, 200) }),
  };
}

export function drillReportData(packet: ReportPacket, q: DataDrill, id: string) {
  const table = packet.tables[q.section];
  if (q.accountId && !inScope(packet, q.accountId)) throw new Error('report_business_scope_invalid');
  if (q.objectId && !table.rows.some(r => r.id === q.objectId && (!q.accountId || r.accountId === q.accountId || (r.kind === 'customer' && r.id === q.accountId)))) {
    throw new Error('report_business_scope_invalid');
  }
  const value = (r: AnalysisRow) => (q.section === 'profit' ? r.grossProfit : q.section === 'receivables' ? r.value : r.progressRate);
  const rows = table.rows
    .filter(r => (!q.accountId || r.accountId === q.accountId || (r.kind === 'customer' && r.id === q.accountId)) && (!q.objectId || r.id === q.objectId))
    .filter(r =>
      q.cohort === 'all'
      || (q.cohort === 'unknown' && value(r) === undefined)
      || (q.cohort === 'positive' && r.grossProfit !== undefined && r.grossProfit > 0)
      || (q.cohort === 'loss' && r.grossProfit !== undefined && r.grossProfit < 0)
      || (q.cohort === 'past-plan' && r.progressRate !== undefined && r.progressRate < 1 && !!r.plannedFinish && r.plannedFinish < packet.asOfDate),
    )
    .sort((a, b) => Math.abs(value(b) ?? 0) - Math.abs(value(a) ?? 0) || a.id.localeCompare(b.id));
  const known = rows.filter(r => value(r) !== undefined);
  const monetary = ['profit', 'receivables'].includes(q.section);
  const knownSubtotal = monetary && known.length ? rounded(known.reduce((n, r) => n + value(r)!, 0)) : undefined;
  const fullAbs = monetary ? table.rows.reduce((n, r) => n + Math.abs(value(r) ?? 0), 0) : 0;
  const selectedAbs = monetary ? known.reduce((n, r) => n + Math.abs(value(r)!), 0) : 0;
  const summary = {
    totalRows: rows.length,
    knownCount: known.length,
    missingCount: rows.length - known.length,
    ...(knownSubtotal === undefined ? {} : { knownSubtotal, unit: table.unit }),
    ...(fullAbs ? { absoluteContributionShare: rounded(selectedAbs / fullAbs * 100) } : {}),
  };
  if (q.offset > rows.length) throw new Error('report_drill_offset_invalid');
  const page = rows.slice(q.offset, q.offset + 20);
  const notes = [
    ...table.notes,
    '汇总覆盖筛选后全部行，当前页最多20行；绝对贡献占比的分母为本报告同表所有已知金额绝对值之和，并非收入份额。',
    '客户应收合同资金与项目利润报表是不同口径；同客户关联不代表同合同或项目因果。',
  ];
  const result: ReportResearch = {
    id,
    kind: 'data',
    title: `${table.title} · ${q.accountId ? '客户下钻' : q.objectId ? '对象下钻' : q.cohort === 'all' ? '全量比较' : q.cohort}`,
    notes,
    items: [
      { kind: 'calculation', title: '筛选口径与完整计算', text: JSON.stringify({ query: q, ...summary }) },
      ...page.map(r => ({ kind: r.kind, title: r.name, text: JSON.stringify(r) })),
    ],
  };
  return { result, rows: page, summary, ...(q.offset + page.length < rows.length ? { nextOffset: q.offset + page.length } : {}), available: table.available };
}
