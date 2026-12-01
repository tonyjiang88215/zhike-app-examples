/** 迷你趋势线形态：上升、回落、波动 */
export type SparkMode = 'up' | 'down' | 'wave';

/** 独立 KPI 卡片定义 */
export interface KpiItem {
  label: string;
  /** 主数值文本，如 ¥6,625 或 57.1% */
  main: string;
  /** 数值右侧小单位，如 万、%、项 */
  unit?: string;
  /** 底部状态摘要说明 */
  sub: string;
  /** 状态色语义：good(翡翠绿) | accent(紫靛) | bad(珊瑚红) | muted(中性灰) */
  tone: 'good' | 'accent' | 'bad' | 'muted';
  spark: SparkMode;
  sparkColor: string;
}

/** 存货映射后的四大经营收入分类 */
export interface RevCategory {
  key: string;
  /** 年度/阶段目标额（万元） */
  target: number;
  /** 已确认实绩收入（万元） */
  actual: number;
  /** 分类实绩毛利率（%） */
  margin: number;
  sub: string;
}

/** 智联原生项目阶段分布项 */
export interface NativeStage {
  id: string;
  name: string;
  count: number;
  /** 阶段风险或压款简注 */
  tag: string;
}

/** 单项目甘特里程碑菱形点 */
export interface GanttDiamond {
  /** 时间轴横向百分比位置 0~100 */
  pos: number;
  st: 'paid' | 'blocked' | 'future';
  tip: string;
}

/** 单项目 WBS 节点排期与单据抓取明细 */
export interface WbsScheduleNode {
  id: string;
  group: string;
  code: string;
  dept: string;
  srcLabel: string;
  srcCls: 'erp' | 'u8' | 'form' | 'miss';
  planText: string;
  actText: string;
  /** 计划起止百分比区间 [start, end] */
  pRange: [number, number];
  /** 实际点亮起止百分比区间，未启动为 null */
  aRange: [number, number] | null;
  /** 超期延长红色区间，未超期为 null */
  overRange: [number, number] | null;
  st: 'done' | 'warn' | 'blocked' | 'todo';
  pill: string;
  docs: string[];
  procure: { item: string; amt: string; st: string }[];
  labor: { who: string; days: string; exp: string; note: string }[];
  cashNote: string;
}

/** 样本项目完整经营与计划时间线数据 */
export interface ProjectRecord {
  id: string;
  stageId: string;
  entity: string;
  revCat: string;
  mode: string;
  /** 交付物流流向：自厂配线 | 直发客户 | 驻厂运营 */
  flow: string;
  name: string;
  code: string;
  customer: string;
  pm: string;
  period: string;
  hoursUsed: number;
  hoursBudget: number;
  node: string;
  autoSrc: string;
  autoType: 'erp' | 'u8' | 'form' | 'miss';
  status: 'ok' | 'warn' | 'blocked';
  /** 节点延期天数，准点为 0 */
  slipDays: number;
  planStart: number;
  planEnd: number;
  actStart: number;
  actPos: number;
  slipEnd: number;
  diamonds: GanttDiamond[];
  /** 金额单位均为万元，毛利率单位为 % */
  contract: number;
  recRev: number;
  estCost: number;
  actCost: number;
  planM: number;
  actM: number;
  recv: number;
  paidCash: number;
  netCash: number;
  wipBlocked: number;
  flags: string[];
  months: string[];
  todayPos: number;
  ribbonEvents: { pos: number; type: 'paid' | 'blocked' | 'change' | 'future'; label: string }[];
  schedule: WbsScheduleNode[];
  revMix: { name: string; amt: number; note: string; color: string }[];
  milestones: { title: string; amt: number; st: 'paid' | 'blocked' | 'todo'; sub: string }[];
  budgetRows: { dim: string; budget: number; actual: number; note: string; isRev?: boolean }[];
}

export interface PortfolioData {
  kpis: KpiItem[];
  revCategories: RevCategory[];
  nativeStages: NativeStage[];
  projects: ProjectRecord[];
}

export type DeptKey = 'sales' | 'supply' | 'service' | 'warehouse' | 'finance';

export interface PairedColItem {
  label: string;
  a: number;
  b: number;
  top: string;
  warn?: boolean;
}

export interface DeptChartSpec {
  title: string;
  sub: string;
  kind: 'funnel' | 'paired' | 'radar';
  funnelSteps?: { val: string; label: string }[];
  paired?: { maxVal: number; legendA: string; legendB: string; items: PairedColItem[] };
  radar?: { axes: string[]; curVals: number[]; planVals: number[]; curLabel: string; planLabel: string };
}

export interface DeptWorkspaceConfig {
  key: DeptKey;
  name: string;
  shortRole: string;
  scopeHint: string;
  kpis: KpiItem[];
  charts: [DeptChartSpec, DeptChartSpec];
  todosTitle: string;
  todosBadge: string;
  todos: {
    owner: string;
    role: string;
    projId: string;
    proj: string;
    wbs: string;
    gap: string;
    due: string;
    delay: string;
    impact: string;
  }[];
  ledgerTitle: string;
  ledgerSub: string;
  columns: string[];
  rows: {
    projId: string;
    cells: { text: string; sub?: string; tone?: 'strong' | 'accent' | 'good' | 'bad' | 'warn' | 'muted' | 'badge-miss' | 'badge-ok'; align?: 'right' }[];
  }[];
}
