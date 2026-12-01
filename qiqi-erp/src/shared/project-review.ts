import { stageIssue, type ProjectReviewItem, type ProjectWorkbench } from './project-workbench.js';

export type ReviewPeriod = '7d' | '30d' | 'all';
/** 阶段是当前项目的阶段ID、all或unassigned；期间只约束有日期的业务记录。 */
export type ProjectReviewScope = { stage: string; period: ReviewPeriod };
export type ProjectReviewChoice = ProjectReviewItem & { /** null为未提供业务日期；缺省为当前状态或原计划。 */ recordDate?: string | null };
export type ProjectRecentRecord = { id: string; sourceId: string; kind: 'report' | 'deliverable' | 'task'; stageId: string | null; title: string; date: string | null; text: string; author: string };
export const matchesReviewStage = (stage: string, id: string | null) => stage === 'all' || (stage === 'unassigned' ? id === null : id === stage);
export function reviewScopeName(value: ProjectWorkbench, stage: string): string {
  return stage === 'all' ? '全部阶段' : stage === 'unassigned' ? '未关联阶段' : value.project.stages.status === 'ready' ? value.project.stages.data.find(s => s.id === stage)?.name ?? '阶段资料不可读' : '阶段资料不可读';
}
export function reviewPeriodWindow(period: ReviewPeriod, asOfDate: string): { from: string | null; to: string } {
  if (period === 'all') return { from: null, to: asOfDate };
  const from = new Date(`${asOfDate}T00:00:00Z`); from.setUTCDate(from.getUTCDate() - (period === '7d' ? 6 : 29));
  return { from: from.toISOString().slice(0, 10), to: asOfDate };
}
export function projectRecentRecords(value: ProjectWorkbench, scope: ProjectReviewScope) {
  const records: ProjectRecentRecord[] = [];
  if (value.reports.status === 'ready') for (const r of value.reports.data) records.push({ id: `report:${r.id}`, sourceId: `report:${r.id}`, kind: 'report', stageId: r.stageId, title: r.code || '项目执行汇报', date: r.date, text: r.text || '执行说明未提供', author: r.author });
  if (value.deliverables.status === 'ready') for (const d of value.deliverables.data) records.push({ id: `deliverable:${d.id}`, sourceId: `deliverable:${d.id}`, kind: 'deliverable', stageId: d.stageId, title: d.name, date: d.submittedAt, text: d.text || '成果说明未提供', author: d.author });
  if (value.tasks.status === 'ready') for (const t of value.tasks.data) if (t.done === true && t.actualFinish) records.push({ id: `task-completed:${t.id}`, sourceId: `task:${t.id}`, kind: 'task', stageId: t.stageId, title: t.name, date: t.actualFinish, text: '任务记录明确完成；实际完成日期来自 ERP。', author: t.owners.join('、') });
  const scoped = records.filter(r => matchesReviewStage(scope.stage, r.stageId)), window = reviewPeriodWindow(scope.period, value.asOfDate);
  const happened = scoped.filter(r => r.date && r.date <= window.to).sort((a, b) => b.date!.localeCompare(a.date!));
  return { dated: happened.filter(r => !window.from || r.date! >= window.from), undated: scoped.filter(r => !r.date), future: scoped.filter(r => r.date && r.date > window.to), latestReport: happened.find(r => r.kind === 'report') ?? null, latestDeliverable: happened.find(r => r.kind === 'deliverable') ?? null, window };
}
export function projectNextPlan(value: ProjectWorkbench, stage: string): { sourceId: string; title: string; date: string; kind: 'stage' | 'task' } | null {
  const plans: { sourceId: string; title: string; date: string; kind: 'stage' | 'task' }[] = [];
  if (value.project.stages.status === 'ready' && stage !== 'unassigned') for (const s of value.project.stages.data) if (matchesReviewStage(stage, s.id) && s.done !== true && s.plannedFinish && s.plannedFinish >= value.asOfDate) plans.push({ sourceId: `stage:${s.id}`, title: s.name, date: s.plannedFinish, kind: 'stage' });
  if (value.tasks.status === 'ready') for (const t of value.tasks.data) if (matchesReviewStage(stage, t.stageId) && t.done !== true && t.plannedFinish && t.plannedFinish >= value.asOfDate) plans.push({ sourceId: `task:${t.id}`, title: t.name, date: t.plannedFinish, kind: 'task' });
  return plans.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}
export function scopedProjectReviewItems(value: ProjectWorkbench, scope: ProjectReviewScope): ProjectReviewChoice[] {
  const p = value.project, items: ProjectReviewChoice[] = [], recent = projectRecentRecords(value, scope);
  if (p.stages.status === 'ready' && scope.stage !== 'unassigned') for (const s of p.stages.data) if (matchesReviewStage(scope.stage, s.id)) items.push(...stageIssue(p, value.asOfDate, s));
  if (value.tasks.status === 'ready') for (const t of value.tasks.data) if (matchesReviewStage(scope.stage, t.stageId) && t.plannedHours !== null && t.effectiveHours !== null && t.effectiveHours > t.plannedHours) items.push({ id: `task-hours:${t.id}`, kind: '累计任务投入', title: `${t.name} · 生效工时超原计划`, fact: `累计原计划 ${t.plannedHours} 小时，已生效 ${t.effectiveHours} 小时，不代表本期工时。`, question: '投入差额对应什么工作？还有哪些工作需要另行估算？', suggestion: '先核对范围与原始工时，再确认后续安排。', refs: [`task:${t.id}`], internalOnly: true });
  for (const r of [...recent.dated, ...recent.undated]) items.push({ id: r.id, kind: `${r.date ? '' : '无日期'}${({ report: '执行汇报', deliverable: '成果提交', task: '任务实际完成' })[r.kind]}`, title: r.title,
    fact: r.kind === 'report' ? r.text : `${r.date ?? '日期未提供'} · ${r.title} · ${r.kind === 'deliverable' ? '记录有成果提交，不表示客户验收。' : '任务记录明确完成。'}`, question: '哪些内容已确认？还需要向谁核对？', suggestion: '根据原始依据区分事实、原作者陈述与待确认建议。', refs: [r.sourceId], internalOnly: r.kind !== 'deliverable', recordDate: r.date });
  // 有日期的本期记录优先于累计核对事项；无日期来源留在末尾供显式选择。
  items.sort((a, b) => (a.recordDate === null ? 2 : a.recordDate === undefined ? 1 : 0) - (b.recordDate === null ? 2 : b.recordDate === undefined ? 1 : 0));
  items.unshift({ id: 'project-summary', kind: '项目与原计划', title: `${p.name} · ${reviewScopeName(value, scope.stage)}`, fact: `查看范围：${reviewScopeName(value, scope.stage)}；项目原计划结束 ${p.plannedFinish ?? '未提供'}。原计划与累计状态不按记录期间裁剪。`, question: '本次复盘需要确认哪些项目安排？', suggestion: '结合所选依据准备问题，不把资料缺失当作没有工作。', refs: ['project'], internalOnly: false });
  return items;
}
