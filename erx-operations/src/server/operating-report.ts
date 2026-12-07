import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { analyzeOperating, createOperatingReadContext } from './operating-analyst.js';
import { investigateOperating } from './operating-investigation.js';
import { parseOperatingQuery, type OperatingAnalysis, type OperatingQuery } from '../shared/operating-analysis.js';
import type { DiagnosisInput, DiagnosisResult } from '../shared/operating-diagnosis.js';
import {
  buildReportPacket,
  parseReportNarrative,
  reportInput,
  reportSectionKeys,
  requiredReportSections,
  type ReportProfile,
  type OperatingReport,
  type ReportMiniCard,
  type ReportNarrative,
  type ReportBlock,
  type ReportPacket,
  type ReportSectionKey,
  type ReportChartResult,
  type ReportTableResult,
} from '../shared/operating-report.js';
import { parseDataDrill, drillReportData, type ResearchRead, type DataDrill } from './operating-report-research.js';
import { reportNarrativeIssues, type ReportRevision, type ReportRevisionIssue } from '../shared/operating-report-quality.js';
import { publishOperatingDocument } from './operating-report-document.js';

type State = {
  version: 1;
  packet: ReportPacket;
  diagnosis: DiagnosisResult;
  query: OperatingQuery;
  renderedVisuals?: string[];
  research?: ResearchRead[];
  draft?: Partial<ReportNarrative>;
};

async function digest(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(n => n.toString(16).padStart(2, '0')).join('');
}
async function owner() {
  return digest(JSON.stringify(['erx-operations-v1', getCurrentUser().workspaceMemberId]));
}
const key = (who: string, id: string) => `operating-report:${who}:${id}`;

async function save(state: State, who: string) {
  const reportId = crypto.randomUUID(), value = JSON.stringify(state), bytes = new TextEncoder().encode(value);
  if (bytes.length > 512000) throw new Error('report_scope_too_large_narrow_scope');
  const parts: string[] = [], decoder = new TextDecoder('utf-8', { fatal: true });
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + 60 * 1024, bytes.length);
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
    parts.push(decoder.decode(bytes.subarray(start, end)));
    start = end;
  }
  await Promise.all(parts.map((part, i) => kv.set(`${key(who, reportId)}:${i}`, part, { ttlInSeconds: 3600 })));
  await kv.set(key(who, reportId), JSON.stringify({ version: 1, parts: parts.length, digest: await digest(value) }), { ttlInSeconds: 3600 });
  return reportId;
}

async function load(raw: unknown, keys: readonly string[]) {
  const input = reportInput(raw, ['reportId', ...keys]);
  if (typeof input.reportId !== 'string' || !/^[a-f0-9-]{36}$/.test(input.reportId)) throw new Error('report_id_invalid');
  const who = await owner(), base = key(who, input.reportId), value = await kv.get(base);
  if (!value) throw new Error('report_unavailable');
  const manifest = JSON.parse(value) as { version: number; parts: number; digest: string };
  if (manifest.version !== 1 || !Number.isInteger(manifest.parts) || manifest.parts < 1 || manifest.parts > 9 || !/^[a-f0-9]{64}$/.test(manifest.digest)) {
    throw new Error('report_unavailable');
  }
  const parts = await Promise.all(Array.from({ length: manifest.parts }, (_, i) => kv.get(`${base}:${i}`)));
  if (parts.some(p => p === null)) throw new Error('report_unavailable');
  const json = parts.join('');
  if ((await digest(json)) !== manifest.digest) throw new Error('report_unavailable');
  const state = JSON.parse(json) as State;
  if (state.version !== 1 || state.diagnosis.phase === 'complete') throw new Error('report_unavailable');
  return { input, state, who };
}

function researchNextAction(state: State, reportId: string): string | undefined {
  const reads = state.research ?? [], packet = state.packet;
  const plans: DataDrill[] = [];
  for (const section of requiredReportSections(packet)) {
    const table = packet.tables[section];
    if (!table.available || !table.rows.length) continue;
    const cohorts: DataDrill['cohort'][] = section === 'profit' && table.rows.some(r => typeof r.value === 'number' && r.value !== 0)
      ? ['positive', 'loss']
      : ['all'];
    for (const cohort of cohorts) plans.push({ section, cohort, offset: 0 });
  }
  const pending = plans.find(p => !reads.some(r => r.query.section === p.section && r.query.cohort === p.cohort && !r.query.accountId && !r.query.objectId));
  if (pending) {
    return `先完成有价值的数值下钻，再选择重点调查。直接调用drill-report-data：${JSON.stringify({ reportId, ...pending })}。summary覆盖完整筛选集，不要用预览代替下钻。`;
  }
  return undefined;
}

function progress(state: State, reportId: string, includePacket = false) {
  const d = state.diagnosis, c = d.candidates.find(item => item.id === d.currentCandidateId);
  let nextAction = d.phase === 'scanned'
    ? '从候选选择1—3个会改变管理决策的重点，focus-report-topic；sources为空是尚未读取实单，不表示业务没有记录。'
    : d.phase === 'reviewed'
      ? '可继续选择另一个重点；已有关键调查即编写草稿并render-operating-report，不反复扫描。'
      : 'read-report-evidence：按问题选取客户settlements/contracts/receipts或项目execution/changes/timesheets/finance。';
  if (d.phase === 'focused' && c) {
    const section = c.kind === 'customer' ? 'settlements' : c.theme === 'loss' ? 'finance' : 'execution';
    nextAction = `下一步直接调用read-report-evidence：${JSON.stringify({ reportId, section, check: 'context', purpose: c.kind === 'customer' ? '核对本客户的应收合同收款计划逾期节点' : '核对当前项目执行记录及财务口径边界' })}。必须先完成本问题的一次合法读取。`;
  }
  if (d.phase === 'investigating') {
    if (c?.theme === 'loss' && d.sources.some(s => s.origin === 'finance')) {
      nextAction = '下一步assess-report-topic，verdict=unresolved。财务数值可确认，未取得互斥归集明细，不再读取这个问题或确认亏损原因。';
    } else if (c?.kind === 'customer' && !d.sources.some(s => s.origin === 'receipts')) {
      nextAction = `下一步read-report-evidence：${JSON.stringify({ reportId, section: 'receipts', check: 'refute', purpose: '核对该客户近期实际收款单是否已有到账记录' })}；完成反证核对后再assess-report-topic。`;
    } else {
      nextAction = '如已完成反证核对则调用assess-report-topic；没有可引用实单时verdict=unresolved，quotes=[]、counterQuotes=[]。';
    }
  }
  if (d.phase === 'scanned' || d.phase === 'reviewed') nextAction = researchNextAction(state, reportId) ?? nextAction;
  return {
    type: 'operating-report-progress-v1',
    reportId,
    phase: d.phase,
    scope: state.packet.scope,
    projectCount: d.projectCount,
    asOfDate: d.asOfDate,
    ...(includePacket
      ? {
          figures: state.packet.figures,
          tables: reportSectionKeys.map(k => ({
            id: `table:${k}`,
            available: state.packet.tables[k].available,
            totalRows: state.packet.tables[k].rows.length,
            rows: state.packet.tables[k].rows.slice(0, 12),
            notes: state.packet.tables[k].notes,
          })),
          availableVisuals: [
            ...state.packet.charts.map(ch => ({ kind: 'chart', sourceId: ch.id, title: ch.title })),
            ...reportSectionKeys.filter(k => state.packet.tables[k].available).map(k => ({ kind: 'table', sourceId: k, title: state.packet.tables[k].title })),
            { kind: 'table', sourceId: 'calculations', title: '计算底稿' },
          ],
        }
      : {}),
    basisIds: [
      ...state.packet.figures.map(f => f.id),
      ...reportSectionKeys.map(k => `table:${k}`),
      ...d.findings.map(f => `finding:${f.candidateId}`),
      ...(state.research ?? []).map(r => r.result.id),
    ],
    candidates: d.candidates,
    sources: d.sources,
    findings: d.findings,
    checks: d.checks,
    nextAction,
  };
}

async function readPacket(query: OperatingQuery, profile?: ReportProfile): Promise<ReportPacket> {
  const data = await readOperatingEconomics(), reads = query.projectId ? undefined : createOperatingReadContext();
  const base = await analyzeOperating({ ...query, view: profile ? 'profit' : 'overview', offset: 0 }, data, reads);
  const all = async (view: OperatingQuery['view']) => {
    let result: OperatingAnalysis | undefined;
    const rows: OperatingAnalysis['rows'] = [];
    let offset = 0;
    for (let page = 0; page < 100; page++) {
      const r = await analyzeOperating({ ...query, view, offset, ...(base.snapshot ? { snapshot: base.snapshot } : {}) }, data, reads);
      result ??= r;
      rows.push(...r.rows);
      if (r.nextOffset === undefined) return { ...result, rows, offset: 0, nextOffset: undefined };
      if (r.nextOffset <= offset) throw new Error('report_pagination_invalid');
      offset = r.nextOffset;
    }
    throw new Error('report_scope_too_large_narrow_scope');
  };
  const views = {} as Record<ReportSectionKey, OperatingAnalysis | null>;
  for (const k of reportSectionKeys) {
    views[k] = (query.projectId || profile) && k === 'receivables' ? null : await all(k);
  }
  return buildReportPacket(base, views, profile);
}

export async function prepareOperatingReport(raw: unknown) {
  const input = reportInput(raw, ['accountId', 'projectId', 'profile']), { profile, ...r } = input;
  if (profile !== undefined && (profile !== 'project-portfolio' || r.accountId || r.projectId)) throw new Error('report_profile_invalid');
  const query = parseOperatingQuery({ view: 'overview', ...r }), who = await owner();
  const packet = await readPacket(query, profile as ReportProfile | undefined);
  const diagnosis = await investigateOperating({ action: 'scan', lens: 'overview', ...r }, undefined, profile === 'project-portfolio');
  if (packet.snapshot !== diagnosis.snapshot) throw new Error('operating_analysis_snapshot_changed');
  const state: State = { version: 1, packet, diagnosis, query };
  return progress(state, await save(state, who), true);
}

export async function stepOperatingReport(raw: unknown, action: 'focus' | 'read' | 'assess') {
  const keys = {
    focus: ['candidateId', 'question', 'supportTest', 'refuteTest'],
    read: ['section', 'purpose', 'check'],
    assess: ['verdict', 'claim', 'quotes', 'counterQuotes', 'limit', 'nextAction'],
  } as const;
  const { input, state, who } = await load(raw, keys[action]);
  const { reportId: _, ...fields } = input;
  try {
    state.diagnosis = await investigateOperating({ action, receipt: state.diagnosis.receipt, ...fields } as DiagnosisInput);
  } catch (error) {
    const recoverable = ['diagnosis_input_invalid', 'diagnosis_project_required', 'diagnosis_original_read_required', 'diagnosis_assessment_required'];
    if (!(error instanceof Error) || !recoverable.includes(error.message)) throw error;
    const fresh = await readPacket(state.query, state.packet.profile);
    if (JSON.stringify(fresh) !== JSON.stringify(state.packet)) throw new Error('report_data_changed_prepare_again');
    const current = progress(state, input.reportId as string);
    return { ...current, nextAction: `本次调用未执行（${error.message}），沿用当前reportId，不重新prepare。${current.nextAction}` };
  }
  return progress(state, await save(state, who));
}

export async function renderOperatingReport(raw: unknown): Promise<ReportMiniCard | ReportRevision> {
  const { input, state } = await load(raw, ['delivery', 'headline', 'summary', 'basisIds', 'judgments', 'sections', 'decisions']);
  const { delivery, ...content } = input;
  if (delivery !== undefined && delivery !== 'reformat') throw new Error('report_delivery_invalid');
  if (delivery === 'reformat' && Object.keys(content).length !== 1) throw new Error('report_reformat_input_invalid');
  const submitted = Object.keys(content).length === 1 ? { reportId: input.reportId, ...state.draft } : content;
  const revise = (issues: ReportRevisionIssue[]): ReportRevision => ({
    type: 'operating-report-v1',
    phase: 'revision_required',
    reportId: input.reportId as string,
    issues,
    nextAction: '本次草稿未发布，不是已完成报告。保留当前reportId及已读证据，按issues.path通过write-report-section/write-report-analysis修正对应项；最后render-operating-report只传最新reportId发布。',
  });
  let narrative;
  try {
    narrative = parseReportNarrative(submitted, state.packet, state.diagnosis, state.renderedVisuals ?? [], (state.research ?? []).map(r => r.result));
  } catch (error) {
    const code = error instanceof Error ? (error.message.split(':')[0] ?? '') : '';
    const hints: Record<string, [string, string]> = {
      report_reference_invalid: ['basisIds', '依据仅从本次工具basisIds目录原样复制；图表refId只放blocks，不能放basisIds。'],
      report_section_basis_required: ['sections.basisIds', '每节必须包含自己的table:key，例如profit对应table:profit。'],
      report_visual_not_rendered: ['sections.blocks.refId', '只引用已调用Chart/Table工具返回的真实refId，每个可视化仅出现一次且放在所属章节。'],
      report_text_invalid: ['narrative', '检查正文中缺失、空字符串或超过maxLength的文本字段。'],
      report_structure_invalid: ['narrative', '全局/客户恰好三章节（profit、receivables、delivery），项目组合/单项目恰好两章节（profit、delivery）；judgments和decisions各1—4项。'],
      report_analysis_required: ['sections.blocks', '每节至少两个paragraph论证；chart/table/callout不能替代这两个段落。'],
      report_section_invalid: ['sections.key', '全局/客户使用profit、receivables、delivery；项目组合/单项目仅profit、delivery。'],
      report_sections_required: ['sections.key', '所需章节各出现一次，不能重复或省略。'],
      report_block_invalid: ['sections.blocks.kind', 'block只允许paragraph、callout、chart或table。'],
    };
    if (!hints[code]) throw error;
    const [path, requirement] = hints[code]!;
    return revise([{ path, code, requirement }]);
  }
  const issues = reportNarrativeIssues(narrative);
  if (issues.length) return revise(issues);
  const pendingResearch = researchNextAction(state, input.reportId as string);
  if (pendingResearch) return revise([{ path: 'research', code: 'report_research_incomplete', requirement: pendingResearch }]);
  const report: OperatingReport = {
    type: 'operating-report-v1',
    phase: 'complete',
    reportId: input.reportId as string,
    createdAt: new Date().toISOString(),
    packet: state.packet,
    diagnosis: state.diagnosis,
    research: (state.research ?? []).map(r => r.result),
    ...narrative,
  };
  if (delivery === 'reformat') {
    const packet = { ...report.packet, notes: ['本报告沿用既有分析快照更新排版；数据与业务依据保留原读取时间。', ...report.packet.notes] };
    return publishOperatingDocument({ ...report, packet }, `layout-v3-${report.reportId}`);
  }
  const fresh = await readPacket(state.query, state.packet.profile);
  if (JSON.stringify(fresh) !== JSON.stringify(state.packet)) throw new Error('report_data_changed_prepare_again');
  await verifyResearch(state, fresh);
  const done = await investigateOperating({ action: 'finish', receipt: state.diagnosis.receipt });
  const diagnosis = { candidates: done.candidates, sources: done.sources, findings: done.findings, checks: done.checks };
  return publishOperatingDocument({ ...report, diagnosis });
}

export async function writeOperatingReport(raw: unknown, part: 'analysis' | 'section') {
  const fields = part === 'section'
    ? ['key', 'title', 'paragraph1', 'paragraph2', 'paragraph3', 'impactTitle', 'impactText', 'chartRefId', 'tableRefId', 'basisIds']
    : ['kind', 'headline', 'summary', 'label', 'replaceLabel', 'analysis', 'issue', 'replaceIssue', 'review', 'condition', 'choice', 'evidence', 'alternativeCondition', 'alternativeChoice', 'alternativeEvidence', 'basisIds'];
  const { input, state, who } = await load(raw, fields), draft = { ...state.draft };
  const str = (k: string, max = 1800) => {
    const value = input[k];
    if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`report_draft_field_invalid:${k}`);
    return value.trim();
  };
  const allowed = new Set(progress(state, input.reportId as string).basisIds);
  const result = (reportId: string, accepted: boolean, issues: ReportRevisionIssue[] = []) => {
    const current = accepted ? draft : state.draft ?? {};
    return {
      type: 'operating-report-draft-v1',
      reportId,
      accepted,
      issues,
      basisIds: [...allowed],
      summaryWritten: !!current.summary,
      judgmentCount: current.judgments?.length ?? 0,
      judgmentLabels: current.judgments?.map(j => j.label) ?? [],
      sectionKeys: current.sections?.map(s => s.key) ?? [],
      decisionCount: current.decisions?.length ?? 0,
      decisionIssues: current.decisions?.map(d => d.issue) ?? [],
      nextAction: accepted
        ? '本次内容已保存到报告草稿，尚未发布。沿用最新reportId；补齐后render-operating-report只传reportId统一校验发布。'
        : '本次内容未写入。按issues修正当前调用，保留同一reportId；basisIds仅从本目录复制。',
    };
  };
  const reject = (path: string, code: string, requirement: string) => result(input.reportId as string, false, [{ path, code, requirement }]);
  let ids: unknown;
  try { ids = typeof input.basisIds === 'string' ? JSON.parse(input.basisIds) : input.basisIds; } catch { return reject('basisIds', 'report_reference_invalid', '依据必须为JSON数组，原样复制本次basisIds目录。'); }
  if (!Array.isArray(ids) || !ids.length || ids.length > 32 || ids.some(id => typeof id !== 'string' || !allowed.has(id)) || new Set(ids).size !== ids.length) {
    return reject('basisIds', 'report_reference_invalid', '含目录外或重复引用。只复制本结果basisIds中的实际ID；chart:只放chartRefId。');
  }
  const basisIds = ids as string[];
  try {
    if (input.replaceLabel !== undefined && input.kind !== 'judgment') throw new Error('report_judgment_replace_invalid');
    if (input.replaceIssue !== undefined && input.kind !== 'decision') throw new Error('report_decision_replace_invalid');
    if (part === 'section') {
      const k = str('key', 30) as ReportSectionKey;
      if (!requiredReportSections(state.packet).includes(k) || !basisIds.includes(`table:${k}`)) throw new Error('report_section_invalid');
      const blocks: ReportBlock[] = [{ kind: 'paragraph', text: str('paragraph1') }];
      if (input.chartRefId !== undefined) {
        const refId = str('chartRefId', 180);
        if (!state.renderedVisuals?.includes(refId) || !state.packet.charts.some(c => `chart:${c.id}` === refId && c.section === k)) throw new Error('report_visual_not_rendered');
        blocks.push({ kind: 'chart', refId });
      }
      blocks.push({ kind: 'paragraph', text: str('paragraph2') });
      if (input.paragraph3 !== undefined) blocks.push({ kind: 'paragraph', text: str('paragraph3') });
      if (input.tableRefId !== undefined) {
        const refId = str('tableRefId', 180);
        if (!state.renderedVisuals?.includes(refId) || ![`table:${k}`, 'table:calculations'].includes(refId)) throw new Error('report_visual_not_rendered');
        blocks.push({ kind: 'table', refId });
      }
      if (input.impactText !== undefined) {
        blocks.push({ kind: 'callout', title: input.impactTitle === undefined ? '对管理选择的影响' : str('impactTitle', 140), text: str('impactText') });
      }
      draft.sections = [...(draft.sections ?? []).filter(s => s.key !== k), { key: k, title: str('title', 180), blocks, basisIds }];
    } else if (input.kind === 'summary') {
      draft.headline = str('headline', 180);
      draft.summary = str('summary');
      draft.basisIds = basisIds;
    } else if (input.kind === 'judgment') {
      const label = str('label', 100), replaceLabel = input.replaceLabel === undefined ? undefined : str('replaceLabel', 100);
      if (replaceLabel !== undefined && !draft.judgments?.some(j => j.label === replaceLabel)) throw new Error('report_judgment_replace_invalid');
      draft.judgments = [...(draft.judgments ?? []).filter(j => j.label !== label && j.label !== replaceLabel), { label, analysis: str('analysis'), basisIds }];
      if (draft.judgments.length > 4) throw new Error('report_structure_invalid');
    } else if (input.kind === 'decision') {
      const issue = str('issue', 140), replaceIssue = input.replaceIssue === undefined ? undefined : str('replaceIssue', 140);
      const options = [{ condition: str('condition', 600), choice: str('choice', 900), evidence: str('evidence', 600) }];
      if (replaceIssue !== undefined && !draft.decisions?.some(d => d.issue === replaceIssue)) throw new Error('report_decision_replace_invalid');
      if (input.alternativeCondition !== undefined || input.alternativeChoice !== undefined || input.alternativeEvidence !== undefined) {
        options.push({ condition: str('alternativeCondition', 600), choice: str('alternativeChoice', 900), evidence: str('alternativeEvidence', 600) });
      }
      draft.decisions = [...(draft.decisions ?? []).filter(d => d.issue !== issue && d.issue !== replaceIssue), { issue, review: str('review', 900), options, basisIds }];
      if (draft.decisions.length > 4) throw new Error('report_structure_invalid');
    } else throw new Error('report_draft_part_invalid');
  } catch (error) {
    const [code, field] = error instanceof Error ? error.message.split(':') : [];
    if (code === 'report_draft_field_invalid') return reject(field ?? 'input', code, '本字段须填写非空文本并符合工具maxLength。');
    if (code === 'report_visual_not_rendered') return reject('chartRefId/tableRefId', code, '只能引用本章已调用renderer返回的真实refId。');
    if (code === 'report_section_invalid') return reject('key/basisIds', code, '本章key须属于当前范围，basisIds必须含对应table:key。');
    if (code === 'report_judgment_replace_invalid') return reject('replaceLabel', code, 'replaceLabel必须原样使用judgmentLabels中的现有标题。');
    if (code === 'report_decision_replace_invalid') return reject('replaceIssue', code, 'replaceIssue必须原样使用decisionIssues中的现有议题。');
    if (code === 'report_structure_invalid') return reject('kind/label/issue', code, '核心判断与决策各不超过4项。');
    throw error;
  }
  state.draft = draft;
  return result(await save(state, who), true);
}

export async function renderReportChart(raw: unknown): Promise<ReportChartResult> {
  const { input, state, who } = await load(raw, ['sourceId']), chart = state.packet.charts.find(c => c.id === input.sourceId);
  if (!chart) throw new Error('report_visual_invalid');
  const fresh = await readPacket(state.query, state.packet.profile);
  if (JSON.stringify(fresh) !== JSON.stringify(state.packet)) throw new Error('report_data_changed_prepare_again');
  const refId = `chart:${chart.id}`;
  state.renderedVisuals = [...new Set([...(state.renderedVisuals ?? []), refId])];
  return { type: 'operating-report-chart-v1', reportId: await save(state, who), refId, scope: fresh.scope, asOfDate: fresh.asOfDate, ...(fresh.capturedAt ? { capturedAt: fresh.capturedAt } : {}), chart };
}

export async function renderReportTable(raw: unknown): Promise<ReportTableResult> {
  const { input, state, who } = await load(raw, ['sourceId']);
  if (input.sourceId !== 'calculations' && (!reportSectionKeys.includes(input.sourceId as ReportSectionKey) || !state.packet.tables[input.sourceId as ReportSectionKey].available)) {
    throw new Error('report_visual_invalid');
  }
  const fresh = await readPacket(state.query, state.packet.profile);
  if (JSON.stringify(fresh) !== JSON.stringify(state.packet)) throw new Error('report_data_changed_prepare_again');
  const refId = `table:${input.sourceId}`;
  state.renderedVisuals = [...new Set([...(state.renderedVisuals ?? []), refId])];
  return {
    type: 'operating-report-table-v1',
    reportId: await save(state, who),
    refId,
    scope: fresh.scope,
    asOfDate: fresh.asOfDate,
    ...(fresh.capturedAt ? { capturedAt: fresh.capturedAt } : {}),
    ...(input.sourceId === 'calculations' ? { figures: fresh.figures } : { table: fresh.tables[input.sourceId as ReportSectionKey] }),
  };
}

const comparable = (value: ResearchRead['result']) => {
  const { observedAt: _, ...stable } = value;
  return JSON.stringify(stable);
};

async function verifyResearch(state: State, fresh: ReportPacket) {
  for (const read of state.research ?? []) {
    const result = drillReportData(fresh, read.query, read.result.id).result;
    if (comparable(result) !== comparable(read.result)) throw new Error('report_business_data_changed_prepare_again');
  }
}

export async function drillOperatingReport(raw: unknown) {
  const { input, state, who } = await load(raw, ['section', 'accountId', 'objectId', 'cohort', 'offset']), { reportId: _, ...fields } = input;
  if ((state.research?.length ?? 0) >= 40) throw new Error('report_research_limit_summarize_or_narrow_scope');
  const fresh = await readPacket(state.query, state.packet.profile);
  if (JSON.stringify(fresh) !== JSON.stringify(state.packet)) throw new Error('report_data_changed_prepare_again');
  const id = `research:${crypto.randomUUID()}`;
  const query = parseDataDrill(fields), data = drillReportData(fresh, query, id);
  state.research = [...(state.research ?? []), { query, result: data.result }];
  const reportId = await save(state, who), { basisIds, nextAction } = progress(state, reportId);
  return { type: 'operating-report-drill-v1', reportId, basisIds, nextAction, ...data };
}
