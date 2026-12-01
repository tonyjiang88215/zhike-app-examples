import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import type { ErpProjectSnapshot } from '../../../server/customer-operations/project-source.js';
import type { CommercialOpportunity } from '../../../server/customer-operations/commercial.js';
import type { OperatingEvent } from '../../../server/customer-operations/model.js';
import type { CooperationRef } from '../../../shared/operating-review.js';
export type { CooperationRef } from '../../../shared/operating-review.js';

export type ManagementRole = 'sales' | 'success';
export type OperatingSpace = 'portfolio' | 'cooperation' | 'relationships' | 'review';
export const spaces = { portfolio: '客户组合', cooperation: '并行合作', relationships: '双方关系', review: '合作复盘' } as const;
export const questions = ['理解目标', '明确承诺', '推进使用', '核验成果', '讨论后续'] as const;
export const issueLabels = { commitment: '承诺与条件待核对', receivable: '回款需要关注', delivery: '项目需要关注', growth: '后续合作在推进' } as const;
export type ManagementIssue = keyof typeof issueLabels;
export type ProjectRead = { status: 'not-configured' } | { status: 'ready'; sourceId: string; items: ErpProjectSnapshot[] };
export type Cooperation = {
  /** 客户、对象类型和来源共同构成页面身份，不能把 ERP 编码当 CRM Record ID。 */
  key: string; accountId: string; ref: CooperationRef; title: string;
  /** 金额为单项来源原币基本单位；null 表示未提供，绝不下放客户汇总。 */
  amount: number | null; status: string | null; currency: string;
  /** 当前来源不包含已核验的经营阶段。关注点选择不修改此值。 */
  phase: null;
  project?: ErpProjectSnapshot; opportunity?: CommercialOpportunity;
};

export function cooperationsFor(customer: OperatingDossier, projects: ProjectRead | null): Cooperation[] {
  const existing: Cooperation[] = projects?.status === 'ready' ? projects.items
    .filter(project => project.customerRecordId === customer.id)
    .map(project => ({ key: `${customer.id}:project:${projects.sourceId}:${project.originKey ? project.originKey + ':' : ''}${project.recordId}`, accountId: customer.id,
      ref: { kind: 'project' as const, recordId: project.recordId, sourceId: projects.sourceId, ...(project.originKey ? { originKey: project.originKey } : {}) }, title: project.projectName ?? '未命名项目',
      amount: project.contractAmount, status: project.businessStatus, currency: project.currency ?? 'CNY', phase: null, project })) : [];
  const opportunities: Cooperation[] = customer.opportunityStatus === 'ready' ? customer.opportunities.map(opportunity => ({
    key: `${customer.id}:opportunity:${opportunity.id}`, accountId: customer.id, ref: { kind: 'opportunity' as const, recordId: opportunity.id },
    title: opportunity.name, amount: opportunity.amount, status: opportunity.stage, currency: 'CNY', phase: null, opportunity,
  })) : [];
  return [...existing, ...opportunities];
}

/** 初次进入可以选择首项；显式失效引用必须空选，不能悄悄跳到新商机。 */
export function resolveCooperation(items: Cooperation[], requested: string | undefined) {
  return requested === undefined ? items[0] ?? null : items.find(item => item.key === requested) ?? null;
}

export function cooperationEvents(customer: OperatingDossier, cooperation: Cooperation): { scoped: OperatingEvent[]; background: OperatingEvent[] } {
  const readable = customer.events.filter(event => customer.sourceStates[event.kind] === 'ready');
  const scoped = cooperation.ref.kind === 'opportunity' ? readable.filter(event => event.relatedRecords?.some(ref =>
    ref.objectSlug === 'opportunities' && ref.recordId === cooperation.ref.recordId)) : [];
  const background = readable.filter(event => !event.relatedRecords?.some(ref => ref.objectSlug === 'opportunities'));
  return { scoped, background };
}

/** 这些是经营议题的事实入口，不是健康评分或自动生命周期分类。 */
export function managementIssues(customer: OperatingDossier, erp: ErpCustomerSnapshot | undefined): ManagementIssue[] {
  const issues: ManagementIssue[] = [];
  if (['ready', 'partial'].includes(customer.truth.status) && customer.truth.ongoingStates.length) issues.push('commitment');
  if (erp?.overdueReceivables != null && erp.overdueReceivables > 0) issues.push('receivable');
  if (erp?.overdueProjects != null && erp.overdueProjects > 0) issues.push('delivery');
  if (customer.opportunityStatus === 'ready' && customer.opportunities.length) issues.push('growth');
  return issues;
}
