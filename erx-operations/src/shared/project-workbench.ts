/** 不可读与已完整读取的空来源必须区分，金额和工时缺失保留 null。 */
export type ProjectSource<T> = { status: 'ready'; data: T } | { status: 'unavailable'; code: string };
export type ProjectStage = {
  id: string; name: string; plannedStart: string | null; plannedFinish: string | null;
  actualFinish: string | null; status: string; done: boolean | null;
  /** null 表示 ERP 未明确要求或提交数量，不能推断交付已齐。 */
  requiresDeliverable: boolean | null; submittedCount: number | null; outcome: string;
  plannedHours: number | null; effectiveHours: number | null;
};
export type Project = {
  id: string; code: string; name: string; billTypeId: string | null; customer: string; owner: string;
  plannedStart: string | null; plannedFinish: string | null; currentStageId: string | null;
  /** 项目明确的天转小时系数；缺失时不得假定每天 8 小时。 */
  hoursPerDay: number | null; stages: ProjectSource<ProjectStage[]>;
};
export type ProjectTask = {
  id: string; name: string; stageId: string | null; owners: string[]; status: string; done: boolean | null;
  /** ERP任务分派的人员身份；姓名仅供显示，不能作为筛选身份。 */
  assignees: { id: string; name: string }[];
  plannedStart: string | null; plannedFinish: string | null; actualFinish: string | null;
  /** 完整任务资源计划工期×项目天小时换算率，不是剩余工作量。 */
  plannedHours: number | null; effectiveHours: number | null;
};
export type ProjectReport = { id: string; stageId: string | null; author: string; date: string | null; code: string; text: string };
export type ProjectDeliverable = { id: string; stageId: string | null; name: string; text: string; submittedAt: string | null; author: string; attachments: number | null };
export type ProjectDirectory = { items: Project[]; total: number; offset: number; hasMore: boolean; readAt: string; asOfDate: string };
export type ProjectWorkbench = { project: Project; readAt: string; asOfDate: string; tasks: ProjectSource<ProjectTask[]>; reports: ProjectSource<ProjectReport[]>; deliverables: ProjectSource<ProjectDeliverable[]> };
export type ProjectFinanceEntry = { id: string; name: string; amount: number; currency: string; documentId: string; date: string | null };
/** 各来源独立，不合计费用与分摊为完整成本；预算保留版本。 */
export type ProjectFinance = { projectId: string; readAt: string; sources: Record<string, ProjectSource<ProjectFinanceEntry[]>> };
export type ProjectReviewItem = { id: string; kind: string; title: string; fact: string; question: string; suggestion: string; refs: string[]; internalOnly: boolean };
export type ProjectAudience = 'internal' | 'customer';
export type ProjectEvidence = { id: string; label: string; text: string; internalOnly: boolean };
export const projectTabs = { overview: '项目概览', tasks: '计划与任务', results: '汇报与成果', finance: '工时与收支' } as const;
export type ProjectTab = keyof typeof projectTabs;
export function currentStage(p: Project) { return p.stages.status === 'ready' ? p.stages.data.find(s => s.id === p.currentStageId) ?? null : null; }
export function executionLabel(done: boolean | null, status: string) { return done === true ? '已完成' : done === false ? status === 'TaskStatus.todo' || status === 'TaskStatus.notStarted' ? '未开始' : '进行中' : '执行状态待核对'; }
export function stageIssue(p: Project, asOfDate: string, s = currentStage(p)): ProjectReviewItem[] {
  if (!s) return [];
  const items: ProjectReviewItem[] = [];
  if ((s.done === false && s.plannedFinish && s.plannedFinish < asOfDate) || (s.requiresDeliverable === true && s.submittedCount === 0)) items.push({ id: `stage:${s.id}`, kind: '交付前核对', title: `${s.name} · 阶段交付待核对`,
    fact: `${s.plannedFinish ? `原计划 ${s.plannedFinish} 结束。` : '阶段计划结束未提供。'}${s.done === false && s.plannedFinish && s.plannedFinish < asOfDate ? '原计划日期已过，执行尚未完成。' : ''}${s.requiresDeliverable === true && s.submittedCount === 0 ? '阶段要求提交成果，当前提交数量为零。' : ''}`,
    question: '目前是否已有可审阅成果？由谁核对、何时提交？若安排有变化，需要确认什么？', suggestion: '会同阶段负责人核对成果、剩余工作和提交安排，再确认后续计划。', refs: [`stage:${s.id}`], internalOnly: false });
  if (s.plannedHours !== null && s.effectiveHours !== null && s.effectiveHours > s.plannedHours) items.push({ id: `stage-hours:${s.id}`, kind: '阶段投入偏差', title: `${s.name} · 生效工时超原计划`, fact: `原计划 ${s.plannedHours} 小时，已生效 ${s.effectiveHours} 小时，超出 ${Math.round((s.effectiveHours - s.plannedHours) * 100) / 100} 小时。`, question: '超出部分对应哪些工作？尚未完成的工作量需如何重新估算？', suggestion: '核对任务与资源投入，补充剩余工作估算；不据此直接判断最终成本。', refs: [`stage:${s.id}`], internalOnly: true });
  return items;
}
export function projectReviewItems(value: ProjectWorkbench): ProjectReviewItem[] {
  const items = stageIssue(value.project, value.asOfDate);
  if (value.tasks.status === 'ready') for (const t of value.tasks.data) {
    if (t.plannedHours !== null && t.effectiveHours !== null && t.effectiveHours > t.plannedHours) items.push({ id: `task-hours:${t.id}`, kind: '任务投入偏差', title: `${t.name} · 生效工时超原计划`, fact: `原计划 ${t.plannedHours} 小时，已生效 ${t.effectiveHours} 小时；${executionLabel(t.done, t.status)}。`, question: '超出部分发生在哪些工作？还有多少工作尚未完成？', suggestion: '会同任务负责人核对工作范围与投入，再补充剩余工作估算。', refs: [`task:${t.id}`], internalOnly: true });
  }
  // 汇报原文只作为待讨论资料，不用规则假装已经理解新增范围或客户认可。
  if (value.reports.status === 'ready') for (const r of value.reports.data) items.push({ id: `report:${r.id}`, kind: '执行汇报', title: r.code || `${r.date ?? '日期未提供'} · ${r.author || '项目汇报'}`, fact: r.text || '执行说明未提供。', question: '哪些内容已确认？是否涉及范围、责任或交付安排，需要向谁继续核对？', suggestion: '在原汇报依据上区分已完成工作、待确认问题与下一步建议。', refs: [`report:${r.id}`], internalOnly: true });
  if (!items.some(x => !x.internalOnly)) items.unshift({ id: 'project-summary', kind: '交付概况', title: `${value.project.name} · 核对当前交付`, fact: `当前阶段：${currentStage(value.project)?.name ?? '未能确定'}；项目原计划结束：${value.project.plannedFinish ?? '未提供'}。`, question: '请结合当前可读任务和成果，确认本次例会要解决什么问题。', suggestion: '核对交付要求和已有记录，不把资料缺失当作没有工作。', refs: ['project'], internalOnly: false });
  return items;
}
export function projectEvidence(value: ProjectWorkbench): ProjectEvidence[] {
  const p = value.project;
  const result: ProjectEvidence[] = [{ id: 'project', label: p.name, text: `客户：${p.customer || '未提供'}\n负责人：${p.owner || '未提供'}\n原计划：${p.plannedStart ?? '未提供'}—${p.plannedFinish ?? '未提供'}`, internalOnly: false }];
  if (p.stages.status === 'ready') for (const s of p.stages.data) result.push({ id: `stage:${s.id}`, label: s.name, text: `原计划：${s.plannedStart ?? '未提供'}—${s.plannedFinish ?? '未提供'}\n执行：${executionLabel(s.done, s.status)}\n要求成果：${s.requiresDeliverable === null ? '未提供' : s.requiresDeliverable ? '必须提交' : '未要求必须提交'}\n已提交数量：${s.submittedCount ?? '未提供'}\n阶段成果说明：${s.outcome || '未提供'}\n计划工时：${s.plannedHours ?? '未提供'}\n生效工时：${s.effectiveHours ?? '未提供'}`, internalOnly: true });
  if (value.tasks.status === 'ready') for (const t of value.tasks.data) result.push({ id: `task:${t.id}`, label: t.name, text: `原计划结束：${t.plannedFinish ?? '未提供'}\n执行：${executionLabel(t.done, t.status)}\n任务资源计划工时：${t.plannedHours ?? '未提供'}\n生效工时：${t.effectiveHours ?? '未提供'}\n人员：${t.owners.join('、') || '未提供'}`, internalOnly: true });
  if (value.reports.status === 'ready') for (const r of value.reports.data) result.push({ id: `report:${r.id}`, label: r.code || `${r.date ?? '无日期'}执行汇报`, text: `汇报人：${r.author || '未提供'}\n日期：${r.date ?? '未提供'}\n${r.text}`, internalOnly: true });
  if (value.deliverables.status === 'ready') for (const d of value.deliverables.data) result.push({ id: `deliverable:${d.id}`, label: d.name, text: `提交人：${d.author || '未提供'}\n提交日期：${d.submittedAt ?? '未提供'}\n附件数量：${d.attachments ?? '未提供'}\n${d.text}`, internalOnly: false });
  return result;
}
