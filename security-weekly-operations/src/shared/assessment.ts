import type { DashboardState } from './dashboard.js';

export const assessmentFocuses = ['comprehensive', 'finance', 'compliance', 'operations'] as const;
export type AssessmentFocus = typeof assessmentFocuses[number];
export type AssessmentMode = 'owner' | 'department' | 'project';

export type DiagnosisQuery = {
  scope: string;
  week: DashboardState['week'];
  /** 可选自然周周一日期（YYYY-MM-DD），与看板所选周次保持一致。 */
  weekStart?: string;
  /** 精确项目名称；为空表示按当前公司或部门范围做整体诊断。 */
  project?: string;
  /** 评估侧重维度，默认 comprehensive（全维综合）。 */
  focus?: AssessmentFocus;
};

export type DiagnosisKpi = {
  label: string;
  value: string;
  note: string;
  tone: 'neutral' | 'warn' | 'danger' | 'good';
};

export type ResonanceCell = {
  /** 业务维度名：配置 / 持证 / 超龄 / 考勤 / 督导 / 动态 / 资金。 */
  dim: string;
  /** 语义风险等级，由服务端按固定阈值规则计算。 */
  level: 'high' | 'warn' | 'ok' | 'na';
  label: string;
};

export type ResonanceRow = {
  entity: string;
  department: string;
  /** 触发 warn 或 high 的维度数量。 */
  riskDims: number;
  cells: ResonanceCell[];
  followupStatus: 'tracked' | 'untracked' | 'na';
  summary: string;
};

export type AccountExposure = {
  account: string;
  department: string;
  projects: string[];
  /** 未收余额（万元，保留两位小数）。 */
  outstandingWan: number;
  outstandingLabel: string;
  agingNote: string;
  serviceSignals: string[];
  basisDate: string;
};

export type RedlineSignal = {
  kind: 'repeat' | 'dynamics' | 'temporary' | 'compliance';
  department: string;
  entity: string;
  severity: 'high' | 'warn';
  title: string;
  detail: string;
  period: string;
};

export type FollowupSummary = {
  totalRecords: number;
  trackedEntities: string[];
  untrackedHighRisk: string[];
  note: string;
};

export type DataCoverageItem = {
  module: string;
  period: string;
  status: 'available' | 'partial' | 'unavailable';
  note: string;
};

export type CrossDomainDiagnosis = {
  type: 'cross-domain-diagnosis-v1';
  scope: string;
  week: DashboardState['week'];
  project: string;
  focus: AssessmentFocus;
  mode: AssessmentMode;
  /** 当前真实范围内允许 AI 引用的合法部门/项目/客户白名单。 */
  validEntities: {
    departments: string[];
    projects: string[];
    accounts: string[];
  };
  kpis: DiagnosisKpi[];
  resonanceRows: ResonanceRow[];
  accountExposures: AccountExposure[];
  redlines: RedlineSignal[];
  followupSummary: FollowupSummary;
  dataCoverage: DataCoverageItem[];
  notes: string[];
};

export type AssessmentFinding = {
  /** 必须命中 validEntities 白名单中的真实部门、项目或客户名。 */
  entity: string;
  department: string;
  severity: 'high' | 'warn';
  headline: string;
  rationale: string;
  boundary: string;
};

export type AssessmentAgendaItem = {
  /** 追问对象（真实部门、项目或客户名）。 */
  target: string;
  topic: string;
  question: string;
  evidenceToCheck: string;
};

export type AssessmentActionItem = {
  horizon: 'this_week' | 'preventive';
  target: string;
  action: string;
  expectedOutcome: string;
};

export type AssessmentInput = {
  scope: string;
  week: DashboardState['week'];
  /** 可选自然周周一日期（YYYY-MM-DD），与看板所选周次保持一致。 */
  weekStart?: string;
  project?: string;
  focus?: AssessmentFocus;
  executiveVerdict: string;
  priorityFindings: AssessmentFinding[];
  meetingAgenda: AssessmentAgendaItem[];
  actionRecommendations: AssessmentActionItem[];
};

export type ExecutiveAssessment = {
  type: 'executive-assessment-v1';
  title: string;
  scope: string;
  week: DashboardState['week'];
  project: string;
  focus: AssessmentFocus;
  mode: AssessmentMode;
  /** AI 实时生成的经营定调与研判（经实体验证，与下方系统核定事实分离标注）。 */
  executiveVerdict: string;
  priorityFindings: AssessmentFinding[];
  meetingAgenda: AssessmentAgendaItem[];
  actionRecommendations: AssessmentActionItem[];
  /** 以下字段全部由服务端代码从同源数据实时重算并锁定，绝不采用模型传入的数值。 */
  kpis: DiagnosisKpi[];
  resonanceRows: ResonanceRow[];
  accountExposures: AccountExposure[];
  redlines: RedlineSignal[];
  followupSummary: FollowupSummary;
  dataCoverage: DataCoverageItem[];
  notes: string[];
};

const isStr = (v: unknown): v is string => typeof v === 'string';
const isKpi = (v: unknown): v is DiagnosisKpi =>
  Boolean(v && typeof v === 'object' && isStr((v as DiagnosisKpi).label) && isStr((v as DiagnosisKpi).value) && isStr((v as DiagnosisKpi).note) && ['neutral', 'warn', 'danger', 'good'].includes((v as DiagnosisKpi).tone));
const isCell = (v: unknown): v is ResonanceCell =>
  Boolean(v && typeof v === 'object' && isStr((v as ResonanceCell).dim) && isStr((v as ResonanceCell).label) && ['high', 'warn', 'ok', 'na'].includes((v as ResonanceCell).level));
const isResonanceRow = (v: unknown): v is ResonanceRow =>
  Boolean(v && typeof v === 'object' && isStr((v as ResonanceRow).entity) && isStr((v as ResonanceRow).department) && Number.isSafeInteger((v as ResonanceRow).riskDims) && Array.isArray((v as ResonanceRow).cells) && (v as ResonanceRow).cells.every(isCell) && ['tracked', 'untracked', 'na'].includes((v as ResonanceRow).followupStatus) && isStr((v as ResonanceRow).summary));
const isExposure = (v: unknown): v is AccountExposure =>
  Boolean(v && typeof v === 'object' && isStr((v as AccountExposure).account) && isStr((v as AccountExposure).department) && Array.isArray((v as AccountExposure).projects) && (v as AccountExposure).projects.every(isStr) && typeof (v as AccountExposure).outstandingWan === 'number' && Number.isFinite((v as AccountExposure).outstandingWan) && isStr((v as AccountExposure).outstandingLabel) && isStr((v as AccountExposure).agingNote) && Array.isArray((v as AccountExposure).serviceSignals) && (v as AccountExposure).serviceSignals.every(isStr) && isStr((v as AccountExposure).basisDate));
const isRedline = (v: unknown): v is RedlineSignal =>
  Boolean(v && typeof v === 'object' && ['repeat', 'dynamics', 'temporary', 'compliance'].includes((v as RedlineSignal).kind) && isStr((v as RedlineSignal).department) && isStr((v as RedlineSignal).entity) && ['high', 'warn'].includes((v as RedlineSignal).severity) && isStr((v as RedlineSignal).title) && isStr((v as RedlineSignal).detail) && isStr((v as RedlineSignal).period));
const isCoverage = (v: unknown): v is DataCoverageItem =>
  Boolean(v && typeof v === 'object' && isStr((v as DataCoverageItem).module) && isStr((v as DataCoverageItem).period) && ['available', 'partial', 'unavailable'].includes((v as DataCoverageItem).status) && isStr((v as DataCoverageItem).note));
const isFollowupSummary = (v: unknown): v is FollowupSummary =>
  Boolean(v && typeof v === 'object' && Number.isSafeInteger((v as FollowupSummary).totalRecords) && Array.isArray((v as FollowupSummary).trackedEntities) && (v as FollowupSummary).trackedEntities.every(isStr) && Array.isArray((v as FollowupSummary).untrackedHighRisk) && (v as FollowupSummary).untrackedHighRisk.every(isStr) && isStr((v as FollowupSummary).note));

export function isCrossDomainDiagnosis(value: unknown): value is CrossDomainDiagnosis {
  if (!value || typeof value !== 'object') return false;
  const v = value as CrossDomainDiagnosis;
  return v.type === 'cross-domain-diagnosis-v1'
    && isStr(v.scope) && ['current', 'prior'].includes(v.week) && isStr(v.project)
    && assessmentFocuses.includes(v.focus) && ['owner', 'department', 'project'].includes(v.mode)
    && Boolean(v.validEntities && Array.isArray(v.validEntities.departments) && Array.isArray(v.validEntities.projects) && Array.isArray(v.validEntities.accounts))
    && Array.isArray(v.kpis) && v.kpis.every(isKpi)
    && Array.isArray(v.resonanceRows) && v.resonanceRows.every(isResonanceRow)
    && Array.isArray(v.accountExposures) && v.accountExposures.every(isExposure)
    && Array.isArray(v.redlines) && v.redlines.every(isRedline)
    && isFollowupSummary(v.followupSummary)
    && Array.isArray(v.dataCoverage) && v.dataCoverage.every(isCoverage)
    && Array.isArray(v.notes) && v.notes.every(isStr);
}

export function isExecutiveAssessment(value: unknown): value is ExecutiveAssessment {
  if (!value || typeof value !== 'object') return false;
  const v = value as ExecutiveAssessment;
  return v.type === 'executive-assessment-v1'
    && isStr(v.title) && isStr(v.scope) && ['current', 'prior'].includes(v.week) && isStr(v.project)
    && assessmentFocuses.includes(v.focus) && ['owner', 'department', 'project'].includes(v.mode)
    && isStr(v.executiveVerdict)
    && Array.isArray(v.priorityFindings) && v.priorityFindings.length > 0 && v.priorityFindings.length <= 4
    && v.priorityFindings.every(f => Boolean(f && typeof f === 'object' && isStr(f.entity) && isStr(f.department) && ['high', 'warn'].includes(f.severity) && isStr(f.headline) && isStr(f.rationale) && isStr(f.boundary)))
    && Array.isArray(v.meetingAgenda) && v.meetingAgenda.length > 0 && v.meetingAgenda.length <= 5
    && v.meetingAgenda.every(a => Boolean(a && typeof a === 'object' && isStr(a.target) && isStr(a.topic) && isStr(a.question) && isStr(a.evidenceToCheck)))
    && Array.isArray(v.actionRecommendations) && v.actionRecommendations.length > 0 && v.actionRecommendations.length <= 5
    && v.actionRecommendations.every(r => Boolean(r && typeof r === 'object' && ['this_week', 'preventive'].includes(r.horizon) && isStr(r.target) && isStr(r.action) && isStr(r.expectedOutcome)))
    && Array.isArray(v.kpis) && v.kpis.every(isKpi)
    && Array.isArray(v.resonanceRows) && v.resonanceRows.every(isResonanceRow)
    && Array.isArray(v.accountExposures) && v.accountExposures.every(isExposure)
    && Array.isArray(v.redlines) && v.redlines.every(isRedline)
    && isFollowupSummary(v.followupSummary)
    && Array.isArray(v.dataCoverage) && v.dataCoverage.every(isCoverage)
    && Array.isArray(v.notes) && v.notes.every(isStr);
}

export function assessmentPrompt(state: Pick<DashboardState, 'scope' | 'week' | 'selectedProject'>): string {
  const period = state.week === 'current' ? '本期（11/09–11/15）' : '上期（11/02–11/08）';
  if (state.selectedProject) {
    return `请对「${state.selectedProject}」做一次 ${period} 360° 经营深度体检，拉通配置、持证、超龄、考勤、督导、动态、资金与跟进记录，生成深度评估报告。`;
  }
  if (state.scope === '全公司') {
    return `请站在老板周会视角，对全公司 ${period} 做一次跨板块 AI 经营深度体检，重点识别部门结构反差、管理红线复现、资金与临保敞口，生成周会决策评估报告。`;
  }
  return `请站在部门经理视角，对${state.scope} ${period} 做一次跨板块 AI 经营深度评估，重点识别多维共振风险项目、大客户回款与履约联动敞口及周会追问清单，生成深度评估报告。`;
}
