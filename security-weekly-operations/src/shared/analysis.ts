import type { DashboardState } from './dashboard.js';

export const evidenceSections = ['overview','staffing','certificates','age','movement','daily','schedule','acknowledgments','alerts','configuration-distribution','attendance','inspections','projects','temporary','finance','followups','demonstrations'] as const;
export type EvidenceSection = typeof evidenceSections[number];
export type EvidenceQuery = {
  scope: string;
  week: DashboardState['week'];
  section: EvidenceSection;
  /** 精确项目名称；不传表示当前范围。 */
  project?: string;
  /** 0 起始行偏移；汇总始终覆盖筛选后的全部记录。 */
  offset?: number;
  /** 可选自然周周一日期（YYYY-MM-DD），与看板所选周次保持一致。 */
  weekStart?: string;
};
export type WeeklyEvidence = {
  type: 'weekly-evidence-v1';
  scope: string;
  week: DashboardState['week'];
  section: EvidenceSection;
  project: string;
  title: string;
  source: string;
  period: string;
  dataKind: 'historical' | 'recorded' | 'demo' | 'unavailable';
  metrics: { label: string; value: string }[];
  columns: string[];
  rows: string[][];
  totalRows: number;
  /** -1 表示已到末页，不能把单页当作完整清单。 */
  nextOffset: number;
  notes: string[];
  tab: DashboardState['tab'];
  target: string;
};

export function analysisScenario(scope: string, week: DashboardState['week']) {
  let hash=2166136261;
  for(const c of scope)hash=Math.imul(hash^c.charCodeAt(0),16777619);
  return `weekly-analysis-v1-${(hash>>>0).toString(16)}-${week}`;
}

export function analysisQuestions(state: Pick<DashboardState,'scope'|'tab'|'selectedProject'>): string[] {
  if(state.selectedProject)return [`${state.selectedProject}有哪些值得关注的问题？`,`这个项目上周的问题，这周改善了吗？`,`下一步该查哪些记录、怎么推进？`];
  const labels={people:'人员',long:'长保项目',temporary:'临保项目',finance:'资金'};
  return [`${state.scope}的${labels[state.tab]}，有哪些值得优先关注的问题？`,...({
    people:['哪些项目需要优先补人或补齐持证？','人员变动、考勤和督导记录之间有什么线索？'],
    long:['哪些检查问题连续两周出现？','上周交办的事项，这周有什么进展？'],
    temporary:['临保项目在哪个环节需要跟进？','哪些项目结项和收款还需要核对？'],
    finance:['未收款主要集中在哪些项目和月份？','这些余额能算逾期吗，还需要核对什么？'],
  })[state.tab]];
}

export function isWeeklyEvidence(value: unknown): value is WeeklyEvidence {
  if(!value||typeof value!=='object')return false;
  const v=value as WeeklyEvidence;
  return v.type==='weekly-evidence-v1'&&evidenceSections.includes(v.section)&&typeof v.scope==='string'
    &&['current','prior'].includes(v.week)&&typeof v.title==='string'&&typeof v.source==='string'&&typeof v.period==='string'
    &&['historical','recorded','demo','unavailable'].includes(v.dataKind)&&Number.isSafeInteger(v.totalRows)&&v.totalRows>=0&&Number.isSafeInteger(v.nextOffset)&&v.nextOffset>=-1
    &&Array.isArray(v.metrics)&&v.metrics.every(m=>m&&typeof m.label==='string'&&typeof m.value==='string')
    &&Array.isArray(v.columns)&&v.columns.every(x=>typeof x==='string')&&Array.isArray(v.rows)
    &&v.rows.every(r=>Array.isArray(r)&&r.every(x=>typeof x==='string'))&&Array.isArray(v.notes)&&v.notes.every(x=>typeof x==='string');
}
