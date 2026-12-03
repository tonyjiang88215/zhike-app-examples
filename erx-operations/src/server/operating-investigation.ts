import { operatingBriefObservations } from '../shared/operating-brief.js';
import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { readOperatingMap } from './operating-erp-map.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { analyzeOperating, createOperatingReadContext, readCustomerEvidence, type CustomerEvidenceQuery } from './operating-analyst.js';
import { readOperatingProjectEvidence } from './operating-project-evidence.js';
import { analyzeEconomics, type OperatingQuery } from '../shared/operating-analysis.js';
import {
  parseDiagnosisInput,
  diagnosisCandidates,
  validateDiagnosisQuotes,
  type DiagnosisInput,
  type DiagnosisResult,
  type DiagnosisCandidate,
  type DiagnosisSource,
  type DiagnosisFinding,
} from '../shared/operating-diagnosis.js';

type ReadRequest =
  | { kind: 'customer'; query: CustomerEvidenceQuery }
  | { kind: 'project'; query: { projectId: string; stage: 'all'; period: 'all'; section: 'execution' | 'finance' | 'changes' | 'timesheets' } };
type Observation = { id: string; candidateId: string; purpose: string; check: 'support' | 'refute' | 'context'; request: ReadRequest; sources: DiagnosisSource[]; unavailable: boolean };
type Plan = { candidateId: string; question: string; supportTest: string; refuteTest: string; readIds: string[] };
type State = { version: 1; result: DiagnosisResult; query: OperatingQuery; plan: Plan | null; reads: Observation[]; fundsFingerprint?: string };
const TTL = 3600;

async function owner() {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['erx-operations-v1', getCurrentUser().workspaceMemberId]))))]
    .map(n => n.toString(16).padStart(2, '0'))
    .join('');
}

const key = (who: string, receipt: string) => `operating-investigation:${who}:${receipt}`;

async function save(state: State, who: string, requiredProjectId?: string): Promise<DiagnosisResult> {
  const receipt = crypto.randomUUID();
  state.result.receipt = receipt;
  const value = JSON.stringify(state);
  if (new TextEncoder().encode(value).length > 120000) throw new Error('diagnosis_evidence_limit');
  await kv.set(key(who, receipt), value, { ttlInSeconds: TTL });
  const result = state.result;
  if (result.phase === 'focused' || result.phase === 'investigating') {
    const candidate = result.candidates.find(c => c.id === result.currentCandidateId);
    const hasRefute = state.plan ? state.reads.some(r => state.plan!.readIds.includes(r.id) && r.check === 'refute' && !r.unavailable && r.sources.some(s => s.original)) : false;
    if (candidate?.kind === 'customer' && !hasRefute) {
      result.nextAction = `若需完成反证核对，直接调用：${JSON.stringify({ action: 'read', receipt, ...(requiredProjectId ? { projectId: requiredProjectId } : {}), section: 'receipts', check: 'refute', purpose: '核对该客户近期收款单是否已有实际到账记录' })}；已核对则 assess，引文必须逐字节选自 sources。`;
    }
    return { ...result, metrics: [], candidates: result.candidates.filter(c => c.id === result.currentCandidateId), findings: [] };
  }
  if (result.phase === 'reviewed') {
    return { ...result, metrics: [], candidates: result.candidates.filter(c => !result.findings.some(f => f.candidateId === c.id)) };
  }
  return result;
}

async function current(state: State) {
  const data = await readOperatingEconomics();
  analyzeEconomics(data, { ...state.query, snapshot: state.result.snapshot }, state.result.asOfDate);
  if (state.result.snapshot !== analyzeEconomics(data, state.query, state.result.asOfDate).snapshot) {
    throw new Error('operating_analysis_snapshot_changed');
  }
  if (state.query.accountId) await analyzeOperating({ ...state.query, view: 'profit' }, data);
  return data;
}

async function observe(request: ReadRequest): Promise<{ sources: unknown[]; notes: string[] }> {
  if (request.kind === 'customer') {
    const r = await readCustomerEvidence(request.query);
    return { sources: r.sources, notes: r.notes };
  }
  const r = await readOperatingProjectEvidence(request.query);
  return { sources: r.sources, notes: r.scopeNotes ?? [] };
}

function normalize(raw: unknown[], request: ReadRequest, readId: string): DiagnosisSource[] {
  return raw.slice(0, 8).flatMap((v, index) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
    const r = v as Record<string, unknown>;
    if (typeof r.text !== 'string' || typeof r.label !== 'string') return [];
    return [{
      id: `${readId}:${String(r.id ?? index)}`,
      readId,
      origin: request.query.section,
      anchorId: request.kind === 'customer' ? request.query.accountId : request.query.projectId,
      original: true,
      label: r.label.slice(0, 300),
      text: r.text.slice(0, 3000),
      ...(typeof r.objectSlug === 'string' ? { objectSlug: r.objectSlug } : {}),
      ...(typeof r.recordId === 'string' ? { recordId: r.recordId } : {}),
    }];
  });
}

function readRequest(input: DiagnosisInput, candidate: DiagnosisCandidate): ReadRequest {
  const section = input.section!;
  if (['contracts', 'settlements', 'receipts'].includes(section)) {
    const accountId = candidate.kind === 'customer' ? candidate.objectId : candidate.accountId;
    if (!accountId) throw new Error('diagnosis_customer_not_linked');
    return { kind: 'customer', query: { accountId, section: section as CustomerEvidenceQuery['section'] } };
  }
  if (candidate.kind !== 'project') throw new Error('diagnosis_project_required');
  return { kind: 'project', query: { projectId: candidate.objectId, stage: 'all', period: 'all', section: section as 'execution' | 'finance' | 'changes' | 'timesheets' } };
}

export async function investigateProjectOperating(raw: unknown): Promise<DiagnosisResult> {
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('diagnosis_project_scope_required');
  const { projectId, ...step } = value as Record<string, unknown>;
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9_:-]{1,180}$/.test(projectId) || step.accountId !== undefined || step.objectName !== undefined) {
    throw new Error('diagnosis_project_scope_required');
  }
  return investigateOperating(step.action === 'scan' ? { ...step, projectId } : step, projectId);
}

export async function investigateOperating(raw: unknown, requiredProjectId?: string, projectPortfolio = false): Promise<DiagnosisResult> {
  const input = parseDiagnosisInput(raw), who = await owner();
  if (input.action === 'scan') {
    const lens = input.lens ?? 'overview', data = await readOperatingEconomics();
    let resolvedMap: ReturnType<typeof readOperatingMap> | undefined;
    if (input.objectName) {
      if (input.accountId || input.projectId) throw new Error('diagnosis_scope_invalid');
      resolvedMap = readOperatingMap();
      const name = input.objectName.trim();
      const accounts = (await resolvedMap).directory.items.filter(a => a.name === name);
      const projects = data.items.filter(p => p.name === name);
      if (accounts.length + projects.length !== 1) throw new Error('diagnosis_name_not_unique_use_explicit_scope');
      if (accounts.length) input.accountId = accounts[0]!.id;
      else input.projectId = projects[0]!.id;
    }
    if (projectPortfolio && (input.accountId || input.projectId || input.objectName)) throw new Error('diagnosis_scope_invalid');
    const query: OperatingQuery = { view: projectPortfolio ? 'profit' : 'overview', ...(input.accountId ? { accountId: input.accountId } : {}), ...(input.projectId ? { projectId: input.projectId } : {}) };
    const reads = input.projectId || projectPortfolio ? undefined : createOperatingReadContext(resolvedMap);
    const base = await analyzeOperating(query, data, reads);
    const receivables = !projectPortfolio && !input.projectId && (lens === 'overview' || lens === 'receivables')
      ? await analyzeOperating({ ...query, view: 'receivables', ...(base.snapshot ? { snapshot: base.snapshot } : {}) }, data, reads)
      : null;
    const candidates = diagnosisCandidates(data, base, receivables, lens);
    const result: DiagnosisResult = {
      type: 'operating-diagnosis-v1',
      receipt: '',
      phase: 'scanned',
      lens,
      scope: base.scope,
      ...(input.accountId ? { accountId: input.accountId } : {}),
      observations: operatingBriefObservations(data, base, receivables, lens),
      ...(input.projectId ? { projectId: input.projectId } : {}),
      asOfDate: base.asOfDate,
      ...(base.capturedAt ? { capturedAt: base.capturedAt } : {}),
      ...(base.snapshot ? { snapshot: base.snapshot } : {}),
      projectCount: base.projectCount,
      metrics: base.metrics,
      candidates,
      sources: [],
      findings: [],
      checks: [
        '扫描覆盖当前获权完整范围，独立项目保留。',
        '金额与贡献由服务端计算，未知值不补零；合同资金与会计报表分开。',
        '候选是调查入口；集中度与逾期收款计划不直接证明原因。',
        ...(data.status !== 'ready' ? ['项目报表尚未就绪，不把空缓存视为零。'] : []),
      ],
      nextAction: '默认概览请summarize：传本轮receipt、summary和最多4个实际observations.id作为observationIds；summary概括结构与优先关注方向，不解释未查证原因。用户明确要求原因追查才focus。' + (candidates.length ? 'focus：选择影响较大或节点具体的候选，说明核实问题、支持条件和反证条件。' : 'finish：当前可读来源未形成对应调查候选，不强凑问题或推断经营健康。'),
    };
    return save({
      version: 1,
      result,
      query,
      plan: null,
      reads: [],
      ...(receivables ? { fundsFingerprint: JSON.stringify([receivables.metrics, receivables.rows.map(r => [r.id, r.value])]) } : {}),
    }, who, requiredProjectId);
  }
  const stored = await kv.get(key(who, input.receipt!));
  if (!stored) throw new Error('diagnosis_receipt_unavailable');
  const state = JSON.parse(stored) as State;
  if (state.version !== 1) throw new Error('diagnosis_receipt_unavailable');
  if (requiredProjectId && state.query.projectId !== requiredProjectId) throw new Error('diagnosis_project_scope_changed');
  await current(state);
  const result = state.result;
  if (result.phase === 'complete' || result.phase === 'brief') throw new Error('diagnosis_already_complete');
  if (input.action === 'summarize') {
    if (state.plan || state.reads.length || result.findings.length) throw new Error('diagnosis_brief_before_investigation');
    const ids = new Set(input.observationIds!);
    if ([...ids].some(id => !result.observations?.some(o => o.id === id))) throw new Error('diagnosis_observation_invalid');
    if (ids.has('collection-concentration') && state.fundsFingerprint) {
      const fresh = await analyzeOperating({ ...state.query, view: 'receivables' });
      if (JSON.stringify([fresh.metrics, fresh.rows.map(r => [r.id, r.value])]) !== state.fundsFingerprint) {
        throw new Error('diagnosis_collection_source_changed');
      }
    }
    result.phase = 'brief';
    result.summary = input.summary;
    result.observations = result.observations?.filter(o => ids.has(o.id));
    result.checks = ['观察来自当前获权范围的企企实时合同与一周项目报表缓存。', '这是数据结构与交叉线索，尚未核查业务原因；没有历史切片时不推断趋势。'];
    result.nextAction = '概览已在App呈现。只简短提示可以选择一个关注方向继续追查，不再重复概览、工具数据或流程。';
  } else if (input.action === 'focus') {
    if (state.plan) throw new Error('diagnosis_assessment_required');
    if (result.findings.length >= 3) throw new Error('diagnosis_finish_required');
    const candidate = result.candidates.find(c => c.id === input.candidateId);
    if (!candidate) throw new Error('diagnosis_candidate_invalid');
    if (result.findings.some(f => f.candidateId === candidate.id)) throw new Error('diagnosis_candidate_already_reviewed');
    state.plan = { candidateId: candidate.id, question: input.question!, supportTest: input.supportTest!, refuteTest: input.refuteTest!, readIds: [] };
    result.phase = 'focused';
    result.currentCandidateId = candidate.id;
    result.question = input.question;
    result.sources = [];
    result.nextAction = candidate.kind === 'customer'
      ? 'read：客户候选可读取 settlements（收款计划明细）、contracts（应收合同）、receipts（实际收款单反证核对）。'
      : 'read：项目候选可读取 execution、changes、timesheets 或 finance；财务亏损无互斥归集明细时不可证实原因。';
  } else if (input.action === 'read') {
    if (!state.plan) throw new Error('diagnosis_focus_required');
    if (state.plan.readIds.length >= 6) throw new Error('diagnosis_assess_required');
    const candidate = result.candidates.find(c => c.id === state.plan!.candidateId)!;
    if (candidate.theme === 'loss' && state.reads.some(r => state.plan!.readIds.includes(r.id) && r.request.query.section === 'finance' && !r.unavailable)) {
      throw new Error('diagnosis_assess_required_finance_boundary_reached');
    }
    const request = readRequest(input, candidate), readId = `r${state.reads.length + 1}`;
    let sources: DiagnosisSource[] = [], notes: string[] = [], unavailable = false;
    try {
      const r = await observe(request);
      sources = normalize(r.sources, request, readId);
      notes = r.notes.slice(0, 3);
    } catch {
      unavailable = true;
      notes = ['本次单据明细未能读取，不能当作无记录；可核对另一相关来源，或以尚未证实结束。'];
    }
    state.reads.push({ id: readId, candidateId: candidate.id, purpose: input.purpose!, check: input.check!, request, sources, unavailable });
    state.plan.readIds.push(readId);
    result.phase = 'investigating';
    result.sources = sources;
    result.checks = [`本次${input.check === 'refute' ? '反证核对' : input.check === 'support' ? '支持依据核对' : '来源定位'}：${input.purpose}`, `支持条件：${state.plan.supportTest}`, `反证条件：${state.plan.refuteTest}`, ...notes];
    result.nextAction = candidate.theme === 'loss' && input.section === 'finance' && !unavailable
      ? '必须assess，verdict=unresolved：财务报表数值已核对，但接口未提供可还原毛利的互斥归集明细。可以引用本次finance报表逐字说明数值事实；不能把它当作亏损业务原因，不再继续read这个对象。'
      : 'read或assess：核对单据编码、日期、金额与反证记录（如receipts到账或项目进展）。评估须引用本次sourceId和逐字引文，查不清允许unresolved。';
  } else if (input.action === 'assess') {
    if (!state.plan?.readIds.length) throw new Error('diagnosis_original_read_required');
    const candidate = result.candidates.find(c => c.id === state.plan!.candidateId)!;
    const sources = state.reads.filter(r => state.plan!.readIds.includes(r.id)).flatMap(r => r.sources);
    const quotes = input.quotes ?? [], counterQuotes = input.counterQuotes ?? [];
    if (candidate.theme === 'loss' && input.verdict === 'supported') throw new Error('diagnosis_financial_cause_unverified');
    validateDiagnosisQuotes([...quotes, ...counterQuotes], sources);
    if (candidate.kind === 'project' && input.verdict === 'supported' && quotes.some(q => sources.find(s => s.id === q.sourceId)?.anchorId !== candidate.objectId)) {
      throw new Error('diagnosis_project_link_unverified');
    }
    if (input.verdict !== 'unresolved' && !(input.verdict === 'refuted' ? counterQuotes.length : quotes.length)) {
      throw new Error('diagnosis_original_quote_required');
    }
    if (input.verdict !== 'unresolved' && !state.reads.some(r => state.plan!.readIds.includes(r.id) && r.check === 'refute' && !r.unavailable && r.sources.some(s => s.original))) {
      throw new Error('diagnosis_countercheck_required');
    }
    const finding: DiagnosisFinding = {
      candidateId: candidate.id,
      name: candidate.name,
      fact: candidate.fact,
      question: state.plan.question,
      supportTest: state.plan.supportTest,
      refuteTest: state.plan.refuteTest,
      verdict: input.verdict!,
      claim: input.claim!,
      quotes,
      counterQuotes,
      limit: input.limit!,
      nextAction: input.nextAction!,
    };
    result.findings.push(finding);
    result.phase = 'reviewed';
    result.sources = [];
    state.plan = null;
    delete result.currentCandidateId;
    delete result.question;
    result.nextAction = result.findings.length < 3 ? 'finish或focus：关键问题已核对即可结束；只有其他候选可能改变管理行动时才继续调查。' : 'finish：结束本次调查，不继续机械扫描。';
  } else {
    if (state.plan || (result.candidates.length && !result.findings.length)) throw new Error('diagnosis_assessment_required');
    const cited = new Set(result.findings.flatMap(f => [...f.quotes, ...f.counterQuotes].map(q => q.sourceId))), sources: DiagnosisSource[] = [];
    const reviewedIds = new Set(result.findings.map(f => f.candidateId));
    for (const candidate of result.candidates.filter(c => reviewedIds.has(c.id) && c.theme === 'collection')) {
      const fresh = await analyzeOperating({ view: 'receivables', accountId: candidate.objectId });
      const row = fresh.rows.find(r => r.id === candidate.objectId), unit = fresh.metrics.find(m => m.key === 'contract-overdueReceivables')?.unit ?? '原记录币种';
      if (row?.value !== candidate.value || unit !== candidate.unit) throw new Error('diagnosis_collection_source_changed');
    }
    await Promise.all(state.reads.filter(r => r.sources.some(s => cited.has(s.id))).map(async read => {
      const now = normalize((await observe(read.request)).sources, read.request, read.id);
      for (const old of read.sources.filter(s => cited.has(s.id))) {
        const fresh = now.find(s => s.id === old.id);
        if (!fresh || fresh.text !== old.text || fresh.objectSlug !== old.objectSlug || fresh.recordId !== old.recordId) {
          throw new Error('diagnosis_source_changed');
        }
        sources.push(fresh);
      }
    }));
    const finalData = await current(state);
    result.metrics = analyzeEconomics(finalData, state.query, result.asOfDate).metrics;
    result.candidates = result.candidates.filter(c => reviewedIds.has(c.id) || c.theme === 'loss' || c.theme === 'contribution');
    result.phase = 'complete';
    result.sources = sources.sort((a, b) => a.id.localeCompare(b.id));
    result.checks = ['扫描、选题、ERP实单调查和评估已完成。', '被引用单据已重新读取核验；数值事实不代表业务因果。', '财务亏损原因无互斥归集明细不予证实。'];
    const themes = [...new Set(result.findings.map(f => {
      const theme = result.candidates.find(c => c.id === f.candidateId)?.theme;
      return theme === 'loss' || theme === 'contribution' ? '利润' : theme === 'collection' ? '回款' : theme === 'delivery' ? '交付' : '业务事项';
    }))];
    result.nextAction = `请只回复这一小段完成提示，不加标题、列表，不重复结构化报告：本次已核对${themes.length ? themes.join('、') : '当前可读范围'}。数值事实、业务依据和下一步事项已分别列出，尚未证实的原因不作确定归因。`;
  }
  return save(state, who, requiredProjectId);
}
