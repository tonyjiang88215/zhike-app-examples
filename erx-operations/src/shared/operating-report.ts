import { rounded, type AnalysisMetric, type AnalysisRow, type OperatingAnalysis } from './operating-analysis.js';
import type { DiagnosisResult } from './operating-diagnosis.js';

export const reportSectionKeys = ['profit', 'receivables', 'delivery'] as const;
export type ReportSectionKey = typeof reportSectionKeys[number];
export const reportTitles: Record<ReportSectionKey, string> = {
  profit: '盈利结构与贡献',
  receivables: '回款与结算条件',
  delivery: '交付与投入',
};
export type ReportFigure = AnalysisMetric & { id: string; formula: string };
export type ReportTable = {
  id: string;
  title: string;
  rows: AnalysisRow[];
  metrics: AnalysisMetric[];
  notes: string[];
  available: boolean;
  unit: string;
  totalRows?: number;
};
export type ReportChart = {
  id: string;
  section: ReportSectionKey;
  title: string;
  caption: string;
  unit: string;
  labels: string[];
  values: (number | null)[];
  rowIds?: string[];
};
export type ReportProfile = 'project-portfolio';
export type ReportPacket = {
  profile?: ReportProfile;
  scope: string;
  accountId?: string;
  projectId?: string;
  asOfDate: string;
  capturedAt?: string;
  snapshot?: string;
  projectCount: number;
  figures: ReportFigure[];
  tables: Record<ReportSectionKey, ReportTable>;
  charts: ReportChart[];
  notes: string[];
};
export type ReportBlock = { kind: 'paragraph'; text: string } | { kind: 'callout'; title: string; text: string } | { kind: 'chart' | 'table'; refId: string };
export type ReportSection = { key: ReportSectionKey; title: string; blocks: ReportBlock[]; basisIds: string[] };
export type ReportJudgment = { label: string; analysis: string; basisIds: string[] };
export type ReportDecision = { issue: string; review: string; basisIds: string[]; options: { condition: string; choice: string; evidence: string }[] };
export type ReportNarrative = { headline: string; summary: string; basisIds: string[]; judgments: ReportJudgment[]; sections: ReportSection[]; decisions: ReportDecision[] };
export type ReportChartResult = { type: 'operating-report-chart-v1'; reportId: string; refId: string; chart: ReportChart } & Pick<ReportPacket, 'scope' | 'asOfDate' | 'capturedAt'>;
export type ReportTableResult = { type: 'operating-report-table-v1'; reportId: string; refId: string; table?: ReportTable; figures?: ReportFigure[] } & Pick<ReportPacket, 'scope' | 'asOfDate' | 'capturedAt'>;
export type ReportResearchItem = { kind: string; title: string; text: string; date?: string; objectSlug?: string; recordId?: string };
export type ReportResearch = {
  availability?: 'ready' | 'partial' | 'unavailable';
  failureCode?: string;
  id: string;
  kind: 'data';
  title: string;
  notes: string[];
  items: ReportResearchItem[];
  subjectObject?: 'erp_customer';
  subjectId?: string;
  accountId?: string;
  observedAt?: string;
};
export type OperatingReport = {
  research?: ReportResearch[];
  type: 'operating-report-v1';
  phase: 'complete';
  reportId: string;
  createdAt: string;
  packet: ReportPacket;
  diagnosis: Pick<DiagnosisResult, 'candidates' | 'sources' | 'findings' | 'checks'>;
} & ReportNarrative;

export const reportRowId = (row: AnalysisRow) => `${row.kind}:${row.id}`;
const fieldFigure = (m: AnalysisMetric): ReportFigure => ({
  ...m,
  id: `figure:${m.key}`,
  formula: m.key.startsWith('contract-')
    ? '客户应收合同同币种字段求和；分母为获权客户目录，缺项不补零；不与项目财务相加。'
    : '获权项目利润报表对应字段求和，缺项不补零；毛利直接取报表，不用收入减成本重建。',
});

export const requiredReportSections = (packet: Pick<ReportPacket, 'projectId' | 'profile'>): readonly ReportSectionKey[] =>
  packet.projectId || packet.profile === 'project-portfolio' ? ['profit', 'delivery'] : reportSectionKeys;

export function buildReportPacket(base: OperatingAnalysis, views: Record<ReportSectionKey, OperatingAnalysis | null>, profile?: ReportProfile): ReportPacket {
  const tables = {} as ReportPacket['tables'];
  for (const key of reportSectionKeys) {
    const r = views[key];
    const available = !!r && (key === 'profit' || key === 'delivery' ? r.status === 'ready' : r.metrics.some(m => m.key === 'contract-overdueReceivables'));
    tables[key] = {
      id: `table:${key}`,
      title: reportTitles[key],
      rows: r?.rows ?? [],
      metrics: r?.metrics ?? [],
      notes: r?.notes ?? ['当前项目范围没有独立可核验的客户合同口径，不分摊客户金额到项目。'],
      available,
      unit: key === 'receivables' ? (r?.metrics.find(m => m.key === 'contract-overdueReceivables')?.unit ?? '未提供') : base.currencyCode,
    };
  }
  const figures = base.metrics.map(fieldFigure), rows = tables.profit.rows, known = rows.filter(r => r.grossProfit !== undefined), missing = rows.length - known.length;
  const positive = rounded(known.reduce((n, r) => n + Math.max(0, r.grossProfit!), 0)), loss = rounded(known.reduce((n, r) => n + Math.max(0, -r.grossProfit!), 0));
  const pool = (id: string, label: string, value: number | undefined, unit: string, formula: string) =>
    figures.push({ id: `figure:${id}`, key: id, label, ...(value === undefined ? {} : { value }), unit, knownCount: known.length, missingCount: missing, formula });
  pool('positive-pool', '已知正毛利池', known.length ? positive : undefined, base.currencyCode, '完整获权项目中已知且大于零的报表毛利之和；未知毛利不进入池。');
  pool('loss-pool', '已知亏损拖累', known.length ? loss : undefined, base.currencyCode, '完整获权项目中已知负毛利绝对值之和；不解释亏损业务原因。');
  pool('profit-offset', '已知亏损抵消正毛利', positive > 0 ? rounded(loss / positive * 100) : undefined, '%', '已知负毛利绝对值之和 ÷ 已知正毛利之和 × 100%；正毛利池为0或未知时不计算，可能大于100%。');
  for (const m of tables.receivables.metrics) if (!figures.some(f => f.key === m.key)) figures.push(fieldFigure(m));
  if (base.projectId) {
    const r = tables.delivery.rows[0];
    figures.push({ id: 'figure:project-progress', key: 'project-progress', label: 'ERP项目进度', ...(r?.progressRate === undefined ? {} : { value: rounded(r.progressRate * 100) }), unit: '%', knownCount: r?.progressRate === undefined ? 0 : 1, missingCount: r?.progressRate === undefined ? 1 : 0, formula: '当前项目ERP进度率 × 100%，不代表验收或收入确认。' });
  }
  if (profile === 'project-portfolio') {
    const dRows = tables.delivery.rows, dKnown = dRows.filter(r => r.progressRate !== undefined && !!r.plannedFinish);
    figures.push({ id: 'figure:past-plan-count', key: 'past-plan-count', label: '超过原计划未完成', value: dKnown.filter(r => r.progressRate! < 1 && r.plannedFinish! < base.asOfDate).length, unit: '个', knownCount: dKnown.length, missingCount: dRows.length - dKnown.length, formula: 'ERP进度小于100%且原计划结束日早于观察日的项目数；不等同于违反重新约定的交付承诺。' });
  }
  const charts: ReportChart[] = [];
  if (known.length) {
    charts.push({ id: 'profit-pools', section: 'profit', title: '正负毛利的抵消', unit: base.currencyCode, caption: `已知项目毛利；缺${missing}项。正负值共用零轴，非历史变化。`, labels: ['正毛利池', '亏损拖累'], values: [positive, -loss] });
    const top = [...known].sort((a, b) => Math.abs(b.grossProfit!) - Math.abs(a.grossProfit!)).slice(0, 6);
    charts.push({ id: 'profit-contribution', section: 'profit', title: '项目毛利贡献', unit: base.currencyCode, caption: `按毛利绝对值取前${top.length}项，共${known.length}项已知、${missing}项未知；全部获权行参与计算，明细展示范围另见表注。`, labels: top.map(r => r.name), values: top.map(r => r.grossProfit!), rowIds: top.map(reportRowId) });
  }
  const collection = tables.receivables, comparable = collection.metrics.some(m => m.key === 'contract-overdueReceivables');
  if (comparable) {
    const top = [...collection.rows].filter(r => r.value !== undefined && r.value > 0).sort((a, b) => b.value! - a.value!).slice(0, 6);
    if (top.length) charts.push({ id: 'collection-distribution', section: 'receivables', title: '收款计划逾期分布', unit: collection.unit, caption: `计划逾期前${top.length}位客户；合同资金口径，非会计应收或支付能力判断。`, labels: top.map(r => r.name), values: top.map(r => r.value!), rowIds: top.map(reportRowId) });
  }
  if (base.status === 'ready' && tables.delivery.rows.length) {
    const buckets = [0, 0, 0, 0];
    for (const r of tables.delivery.rows) {
      const index = r.progressRate === undefined ? 3 : r.progressRate >= 1 ? 0 : !r.plannedFinish ? 3 : r.plannedFinish < base.asOfDate ? 1 : 2;
      buckets[index]!++;
    }
    charts.push({ id: 'delivery-distribution', section: 'delivery', title: '项目交付分布', unit: '个', caption: `观察日${base.asOfDate}；依ERP进度率和项目原计划分类，不表示验收或已违反重定承诺。`, labels: ['进度100%', '超过原计划未完成', '未超过原计划', '进度或计划未知'], values: buckets });
  }
  return { ...(profile ? { profile } : {}), scope: profile === 'project-portfolio' ? '项目组合' : base.scope, ...(base.accountId ? { accountId: base.accountId } : {}), ...(base.projectId ? { projectId: base.projectId } : {}), asOfDate: base.asOfDate, ...(base.capturedAt ? { capturedAt: base.capturedAt } : {}), ...(base.snapshot ? { snapshot: base.snapshot } : {}), projectCount: base.projectCount, figures, tables, charts, notes: [...new Set([...base.notes, ...reportSectionKeys.flatMap(k => tables[k].notes)])] };
}

function record(raw: unknown): Record<string, unknown> {
  const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('report_input_invalid');
  return v as Record<string, unknown>;
}
export function reportInput(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  const r = record(raw);
  if (Object.keys(r).some(k => !keys.includes(k))) throw new Error('report_input_invalid');
  return r;
}
function text(v: unknown, max = 1800): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error('report_text_invalid');
  return v.trim();
}
function list(v: unknown, min: number, max: number): unknown[] {
  const r = typeof v === 'string' ? JSON.parse(v) : v;
  if (!Array.isArray(r) || r.length < min || r.length > max) throw new Error('report_structure_invalid');
  return r;
}
function references(raw: unknown, allowed: Set<string>): string[] {
  const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(v) || !v.length || v.length > 32 || v.some(id => typeof id !== 'string' || !allowed.has(id)) || new Set(v).size !== v.length) {
    throw new Error('report_reference_invalid: basisIds须原样取自本报告basisIds目录；三主题可用table:profit、table:receivables、table:delivery。chart引用仅放blocks.refId，不得放basisIds；不要重新prepare。');
  }
  return v;
}

export function parseReportNarrative(raw: unknown, packet: ReportPacket, diagnosis: DiagnosisResult, renderedVisuals: readonly string[] = [], research: readonly ReportResearch[] = []): ReportNarrative {
  const r = reportInput(raw, ['reportId', 'headline', 'summary', 'basisIds', 'judgments', 'sections', 'decisions']);
  const allowed = new Set([...packet.figures.map(f => f.id), ...reportSectionKeys.map(k => `table:${k}`), ...diagnosis.findings.map(f => `finding:${f.candidateId}`), ...research.map(item => item.id)]);
  const basisIds = references(r.basisIds, allowed);
  const judgments = list(r.judgments, 1, 4).map(v => {
    const j = reportInput(v, ['label', 'analysis', 'basisIds']);
    return { label: text(j.label, 100), analysis: text(j.analysis), basisIds: references(j.basisIds, allowed) };
  });
  const requiredKeys = requiredReportSections(packet);
  const usedVisuals = new Set<string>();
  const sections = list(r.sections, requiredKeys.length, requiredKeys.length).map(rawItem => {
    const s = reportInput(rawItem, ['key', 'title', 'blocks', 'basisIds']);
    if (!requiredKeys.includes(s.key as never)) throw new Error('report_section_invalid');
    const key = s.key as ReportSectionKey, sBasis = references(s.basisIds, allowed);
    if (!sBasis.includes(`table:${key}`)) throw new Error('report_section_basis_required');
    const blocks: ReportBlock[] = list(s.blocks, 2, 10).map(v => {
      const b = record(v);
      if (b.kind === 'paragraph') { reportInput(b, ['kind', 'text']); return { kind: 'paragraph', text: text(b.text) }; }
      if (b.kind === 'callout') { reportInput(b, ['kind', 'title', 'text']); return { kind: 'callout', title: b.title === undefined ? '经营含义' : text(b.title, 140), text: text(b.text) }; }
      if (b.kind === 'chart' || b.kind === 'table') {
        reportInput(b, ['kind', 'refId']);
        const refId = text(b.refId, 180), chart = packet.charts.find(c => `chart:${c.id}` === refId);
        if (!renderedVisuals.includes(refId) || usedVisuals.has(refId) || (b.kind === 'chart' && (!chart || chart.section !== key)) || (b.kind === 'table' && refId !== `table:${key}` && refId !== 'table:calculations')) {
          throw new Error('report_visual_not_rendered');
        }
        usedVisuals.add(refId);
        return { kind: b.kind, refId };
      }
      throw new Error('report_block_invalid');
    });
    if (blocks.filter(b => b.kind === 'paragraph').length < 2) throw new Error('report_analysis_required');
    return { key, title: text(s.title, 180), blocks, basisIds: sBasis };
  });
  if (new Set(sections.map(s => s.key)).size !== requiredKeys.length) throw new Error('report_sections_required');
  const decisions = list(r.decisions, 1, 4).map(v => {
    const d = reportInput(v, ['issue', 'review', 'basisIds', 'options']);
    return {
      issue: text(d.issue, 140),
      review: text(d.review, 900),
      basisIds: references(d.basisIds, allowed),
      options: list(d.options, 1, 3).map(opt => {
        const o = reportInput(opt, ['condition', 'choice', 'evidence']);
        return { condition: text(o.condition, 600), choice: text(o.choice, 900), evidence: text(o.evidence, 600) };
      }),
    };
  });
  return { headline: text(r.headline, 180), summary: text(r.summary), basisIds, judgments, sections: requiredKeys.map(key => sections.find(s => s.key === key)!), decisions };
}

export type ReportMiniCard = {
  type: 'operating-report-artifact-v1';
  phase: 'complete';
  reportId: string;
  artifactId: string;
  title: string;
  summary: string;
  scope: string;
  asOfDate: string;
  createdAt: string;
  projectCount: number;
  sectionCount: number;
  metrics: { label: string; value: string; unit: string; coverage: string }[];
};

export function isReportMiniCard(raw: unknown): raw is ReportMiniCard {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as ReportMiniCard, okText = (s: unknown, max: number) => typeof s === 'string' && !!s.trim() && s.length <= max;
  return r.type === 'operating-report-artifact-v1' && r.phase === 'complete' && typeof r.artifactId === 'string' && /^[A-Za-z0-9]{26}$/.test(r.artifactId) && okText(r.reportId, 36) && okText(r.title, 180) && okText(r.summary, 300) && okText(r.scope, 300) && okText(r.asOfDate, 80) && okText(r.createdAt, 80) && Number.isInteger(r.projectCount) && r.projectCount >= 0 && Number.isInteger(r.sectionCount) && r.sectionCount > 0 && Array.isArray(r.metrics) && r.metrics.length <= 3 && r.metrics.every(m => m && typeof m === 'object' && okText(m.label, 200) && okText(m.value, 200) && okText(m.unit, 200) && okText(m.coverage, 200));
}

export function reportHeadlineFigures(packet: ReportPacket): ReportFigure[] {
  const keys = packet.projectId
    ? ['grossProfit', 'project-progress', 'received']
    : packet.profile === 'project-portfolio'
      ? ['grossProfit', 'received', 'past-plan-count']
      : packet.accountId
        ? ['grossProfit', 'contract-outstanding', 'contract-overdueReceivables']
        : ['positive-pool', 'loss-pool', 'profit-offset'];
  return keys.flatMap(key => {
    const f = packet.figures.find(item => item.key === key);
    return f ? [f] : [];
  });
}
