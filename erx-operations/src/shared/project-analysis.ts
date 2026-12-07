import type { AssistantSource } from './project-assistant.js';
import type { ReviewPeriod } from './project-review.js';

export type ProjectAnalysisView = 'progress' | 'delays' | 'effort';
export type ProjectAnalysisInput = {
  projectId: string; stage?: string; period?: ReviewPeriod; view: ProjectAnalysisView;
  /** 工时按阶段或叶子任务分别计算，禁止把两层相加。 */
  level?: 'stage' | 'task';
  onlyOverPlan?: boolean; offset?: number;
  /** ERP分派人员ID；只筛选任务归属，不表示该人员的填报工时。 */
  ownerId?: string;
  /** 当前项目内的来源定位符，必须经服务端重读核对。 */
  sourceIds?: string[];
  groupBy?: 'owner';
  /** 仅决定同口径结果的呈现，不接受模型提供图表数值。 */
  presentation?: 'table' | 'chart';
};
export type ProjectAnalysisRow = {
  kind: 'stage' | 'task' | 'report' | 'deliverable' | 'owner';
  ownerId?: string; taskCount?: number;
  name: string; stageId: string | null; owner: string; date: string | null;
  /** 缺失保持null；工时是累计口径，不受记录期间过滤。 */
  plannedHours: number | null; effectiveHours: number | null;
  overdueDays: number | null; source: AssistantSource;
};
export type ProjectAnalysis = {
  type: 'project-analysis-v1'; projectId: string; projectName: string;
  /** 当前ERP项目已配置阶段总数；不可读为null，不据此推断未记录工作。 */
  projectStageCount: number | null;
  scopeSummary: string;
  stage: string; stageName: string; period: ReviewPeriod; from: string | null; to: string;
  view: ProjectAnalysisView; level: 'stage' | 'task'; onlyOverPlan: boolean;
  readAt: string; asOfDate: string;
  coverage: Record<'stages' | 'tasks' | 'reports' | 'deliverables', 'ready' | 'unavailable'> & {
    /** 仅负责人分组返回；匹配但缺少人员ID的任务仍保留在总计中。 */
    ownerGrouping?: { ungroupedCount: number };
  };
  metrics: { label: string; value: number | null; unit: string }[];
  /** 只包含本页，指标和totalRows针对完整匹配范围。 */
  rows: ProjectAnalysisRow[]; totalRows: number; offset: number; nextOffset?: number;
  unknownCount: number; undatedExcluded: number; futureExcluded: number; notes: string[];
  /** 有界阶段目录，仅供模型解析名称；完整阶段来源可通过read-project翻页。 */
  stages: { id: string; name: string }[];
  owners: { id: string; name: string }[];
  ownerId: string; ownerName: string; sourceIds: string[];
  /** 普通分析折叠为依据；用户明确要求表图时在对话内展开。 */
  groupBy?: 'owner'; presentation: 'table' | 'chart' | 'evidence';
};

export function projectSourceIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { throw new Error('project_ai_source_invalid'); } }
  if (!Array.isArray(value) || value.length > 12 || value.some(id => typeof id !== 'string' || id.length > 160 || !/^(stage|task|report|deliverable):[A-Za-z0-9_-]+$/.test(id)) || new Set(value).size !== value.length) throw new Error('project_ai_source_invalid');
  return value as string[];
}

export const analysisTitles: Record<ProjectAnalysisView, string> = { progress: '近期项目记录', delays: '原计划逾期事项', effort: '计划与生效工时' };
export const analysisNumber = (value: number | null) => value === null ? '未提供' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);

/** 请求的presentation不是实际绘图状态；工具说明与界面共用同一数据判断。 */
export function projectAnalysisDisplay(result: Pick<ProjectAnalysis, 'view' | 'totalRows' | 'unknownCount' | 'metrics' | 'rows'>) {
  const { rows } = result;
  const allZero = result.view === 'effort' && result.totalRows > 0 && result.unknownCount === 0 && result.metrics.every(m => m.value === 0);
  const noNumbers = result.view === 'effort' && rows.length > 0 && rows.every(row => row.plannedHours === null && row.effectiveHours === null);
  const compact = rows.length === 0 || allZero || noNumbers;
  const chartable = !compact && (result.view === 'effort' ? rows.some(row => (row.plannedHours ?? 0) > 0 || (row.effectiveHours ?? 0) > 0) : result.view === 'delays');
  return { allZero, noNumbers, compact, chartable };
}
