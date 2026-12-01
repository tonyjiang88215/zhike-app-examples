import type { ProjectAnalysis, ProjectAnalysisInput, ProjectAnalysisRow } from './project-analysis.js';

/** 临时报表读取结果；不代表已保存资产，也不携带额外读取权限。 */
export type ProjectEffortReportData = {
  type: 'project-effort-report-v1';
  query: ProjectAnalysisInput;
  projectName: string; scopeSummary: string; readAt: string; asOfDate: string;
  coverage: ProjectAnalysis['coverage'];
  totals: ProjectAnalysis['metrics'];
  /** 完整匹配范围，不受明细offset影响；负责人组可能重叠，不可相加。 */
  groups: {
    id: string; name: string; kind: ProjectAnalysisRow['kind'];
    stageId: string | null; ownerId: string | null;
    /** 单位为小时；null为未知，不能补零；不同层级工时不可相加。 */
    plannedHours: number | null; effectiveHours: number | null;
  }[];
  details: { rows: ProjectAnalysisRow[]; offset: number; totalRows: number; nextOffset?: number };
  unknownCount: number; notes: string[];
};
