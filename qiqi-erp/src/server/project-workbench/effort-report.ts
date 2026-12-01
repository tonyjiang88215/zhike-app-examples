import { analyzeProjectData } from './analysis.js';
import { financialRow } from '../customer-financial-data.js';
import type { ProjectEffortReportData } from '../../shared/project-effort-report.js';

/** 只读完整投入结果；总计沿用原执行器，不从分页明细或负责人组重新求和。 */
export async function readProjectEffortReport(input: unknown): Promise<ProjectEffortReportData> {
  const requested = financialRow(input);
  if (requested.view !== undefined && requested.view !== 'effort') throw new Error('project_effort_report_view_invalid');
  const { result: r, matchingRows } = await analyzeProjectData({ ...requested, view: 'effort' });
  const data: ProjectEffortReportData = {
    type: 'project-effort-report-v1',
    query: { projectId: r.projectId, view: 'effort', stage: r.stage, period: r.period, level: r.level, onlyOverPlan: r.onlyOverPlan, sourceIds: r.sourceIds, ...(r.ownerId ? { ownerId: r.ownerId } : {}), ...(r.groupBy ? { groupBy: r.groupBy } : {}), ...(r.presentation === 'evidence' ? {} : { presentation: r.presentation }) },
    projectName: r.projectName, scopeSummary: r.scopeSummary, readAt: r.readAt, asOfDate: r.asOfDate,
    coverage: r.coverage, totals: r.metrics,
    groups: matchingRows.map(row => ({ id: row.source.id, name: row.name, kind: row.kind, stageId: row.stageId, ownerId: row.ownerId ?? null, plannedHours: row.plannedHours, effectiveHours: row.effectiveHours })),
    details: { rows: r.rows, offset: r.offset, totalRows: r.totalRows, ...(r.nextOffset === undefined ? {} : { nextOffset: r.nextOffset }) },
    unknownCount: r.unknownCount,
    notes: r.notes,
  };
  // 超预算拒绝，不能截取前几组后仍声称完整；完整原文仅随明细页交付。
  if (data.groups.length > 1000 || new TextEncoder().encode(JSON.stringify(data)).byteLength > 192 * 1024) throw new Error('project_effort_report_size_exceeded');
  return data;
}
