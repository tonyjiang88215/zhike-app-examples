import { currentStage, type Project, type ProjectFinanceEntry, type ProjectSource } from '../../../shared/project-workbench.js';

export type ProjectView = 'timeline' | 'list';
export type ProjectSort = 'finish' | 'late' | 'name';
export type ProjectGroup = 'none' | 'customer' | 'owner';
/** 同日保留 ERP 来源顺序，缺日期置后；此顺序不表示阶段依赖。 */
export function orderedProjectStages(project: Project) {
  return project.stages.status === 'ready' ? [...project.stages.data].sort((a, b) => (a.plannedStart ?? a.plannedFinish ?? '9999').localeCompare(b.plannedStart ?? b.plannedFinish ?? '9999')) : [];
}
export function matchesProjectStage(scope: string, stageId: string | null) { return scope === 'all' || (scope === 'unassigned' ? stageId === null : scope === stageId); }
/** 只汇总单一来源的原币明细；预算版本与不可读来源均不产生小计。 */
export function financeSourceTotals(kind: string, source: ProjectSource<ProjectFinanceEntry[]>) {
  if (kind === 'budget' || source.status !== 'ready') return null;
  const totals = new Map<string, { currency: string; amount: number; count: number }>();
  for (const entry of source.data) {
    const total = totals.get(entry.currency) ?? { currency: entry.currency, amount: 0, count: 0 };
    total.amount += entry.amount; total.count++;
    if (!Number.isFinite(total.amount)) return null;
    totals.set(entry.currency, total);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
export function projectGroupLabel(project: Project, group: ProjectGroup) { return group === 'customer' ? project.customer || '客户未提供' : group === 'owner' ? project.owner || '负责人未提供' : '全部项目'; }
export function orderProjects(projects: Project[], sort: ProjectSort, group: ProjectGroup, asOfDate: string) {
  return [...projects].sort((a, b) => {
    if (group !== 'none') { const grouped = projectGroupLabel(a, group).localeCompare(projectGroupLabel(b, group), 'zh-CN'); if (grouped) return grouped; }
    if (sort === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    const left = currentStage(a), right = currentStage(b);
    if (sort === 'late') { const late = (p: typeof left) => Boolean(p?.done === false && p.plannedFinish && p.plannedFinish < asOfDate); const urgent = Number(late(right)) - Number(late(left)); if (urgent) return urgent; }
    return (left?.plannedFinish ?? '9999').localeCompare(right?.plannedFinish ?? '9999');
  });
}
