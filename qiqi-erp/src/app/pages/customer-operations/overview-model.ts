import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import type { CommercialOpportunity } from '../../../server/customer-operations/commercial.js';
import { directorScopeKey, type DirectorEntry, type DirectorScope, type EvidenceData } from '../../../shared/director-records.js';
import type { ProjectRead } from './lifecycle-model.js';
import type { Panel } from './records.js';
export type OverviewTab = 'brief' | 'dates' | 'distribution';
export type OperatingDate = {
  id: string; accountId: string; customerName: string; title: string; date: string; scope: DirectorScope;
  nature: '我方安排' | '预计关单' | '服务到期' | '管理回顾' | '项目计划';
  /** null表示未提供生命周期，不以阶段名称或标题猜测。 */
  lifecycle: CommercialOpportunity['lifecycle']; stage?: string | null;
  sourceDate: string | null; detail: string; cooperationLabel?: string; panel?: Panel;
};
export function businessDate(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  if (!businessDate(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(date) : null;
}
export const todayShanghai = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
export const dayAfter = (day: string, count: number) => new Date(Date.parse(day + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10);
export const excerpt = (value: string | null | undefined, limit = 105) => value ? value.length > limit ? value.slice(0, limit).trimEnd() + '…' : value : '';
export function customerFeedback(entries: DirectorEntry[], accountId: string) {
  return entries.filter((e): e is DirectorEntry & { data: EvidenceData } => e.scope.recordId === accountId && e.scope.cooperation !== null && e.data.kind === 'evidence' && ['result', 'quality', 'experience'].includes(e.data.dimension) && e.data.status !== 'draft');
}
/** 只读明确的日期字段，不把事实发生日或正文中的自然语言当未来计划。 */
export function operatingDates(customers: OperatingDossier[], erp: Map<string, ErpCustomerSnapshot>, entries: DirectorEntry[], projects: Map<string, ProjectRead> = new Map()): OperatingDate[] {
  const result: OperatingDate[] = [], ids = new Set(customers.map(c => c.id));
  for (const customer of customers) {
    if (customer.opportunityStatus === 'ready') for (const opportunity of customer.opportunities) {
      const scope: DirectorScope = { recordId: customer.id, cooperation: { kind: 'opportunity', recordId: opportunity.id } };
      const candidates = [{ value: opportunity.businessContext?.nextDate, nature: '我方安排' as const, title: opportunity.businessContext?.nextAction || '核对商机下一步安排' }, { value: opportunity.closeDate, nature: '预计关单' as const, title: opportunity.name }];
      for (const candidate of candidates) {
        const date = businessDate(candidate.value); if (!date) continue;
        result.push({ id: `${directorScopeKey(scope)}:${candidate.nature}:${date}`, accountId: customer.id, customerName: customer.name, title: excerpt(candidate.title, 120), date, scope, nature: candidate.nature,
          lifecycle: opportunity.lifecycle ?? null, stage: opportunity.stage, sourceDate: null, detail: candidate.nature === '预计关单' ? '商机记录中的预计关闭日期，实际成交与执行结果分别核对。' : opportunity.businessContext?.nextAction || '已记录日期，具体安排内容尚未提供。', cooperationLabel: opportunity.name });
      }
    }
    const projectRead = projects.get(customer.id);
    if (projectRead?.status === 'ready') for (const project of projectRead.items) {
      if (project.customerRecordId !== customer.id) continue;
      const scope: DirectorScope = { recordId: customer.id, cooperation: { kind: 'project', recordId: project.recordId, sourceId: projectRead.sourceId, ...(project.originKey ? { originKey: project.originKey } : {}) } };
      for (const candidate of [{ value: project.plannedStart, title: '项目计划开始' }, { value: project.plannedEnd, title: '项目计划结束' }]) {
        const date = businessDate(candidate.value); if (!date) continue;
        result.push({ id: `${directorScopeKey(scope)}:${candidate.title}:${date}`, accountId: customer.id, customerName: customer.name, title: candidate.title, date, scope, nature: '项目计划', lifecycle: null, sourceDate: project.snapshotDate, detail: 'ERP项目中的计划日期，实际进度与完成结果请核对项目来源。', cooperationLabel: project.projectName ?? '未命名项目' });
      }
    }
    const snapshot = erp.get(customer.id), date = businessDate(snapshot?.contractExpiresAt);
    if (snapshot && date) result.push({ id: `${customer.id}:service-end:${date}`, accountId: customer.id, customerName: customer.name, title: '来源合同服务到期', date, scope: { recordId: customer.id, cooperation: null }, nature: '服务到期', lifecycle: null, sourceDate: snapshot.snapshotDate,
      detail: '客户来源提供的到期日期，后续合作结果尚需实际记录。', panel: { kind: 'erp', customer, snapshot } });
  }
  const seen = new Set<string>();
  for (const entry of [...entries].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.id.localeCompare(a.id))) {
    if (!ids.has(entry.scope.recordId) || entry.data.kind !== 'arrangement' && entry.data.kind !== 'attribution') continue;
    const key = `${directorScopeKey(entry.scope)}:${entry.data.kind}`; if (seen.has(key)) continue; seen.add(key);
    const date = businessDate(entry.data.due); if (!date) continue;
    result.push({ id: `management:${entry.id}`, accountId: entry.scope.recordId, customerName: customers.find(c => c.id === entry.scope.recordId)!.name, title: entry.data.kind === 'arrangement' ? '回顾管理安排' : '回顾合作归属核验', date, scope: entry.scope, nature: '管理回顾', lifecycle: null, sourceDate: entry.savedAt,
      cooperationLabel: entry.cooperationLabel, detail: entry.data.kind === 'arrangement' ? entry.data.conclusion : entry.data.subject });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
export function dateWindow(events: OperatingDate[], day: string, days: 30 | 90) {
  const end = dayAfter(day, days - 1);
  return { end, future: events.filter(e => e.date >= day && e.date <= end), past: events.filter(e => e.date < day) };
}
export function dateNature(event: OperatingDate) {
  return event.lifecycle === 'won' || event.lifecycle === 'lost' ? `${event.lifecycle === 'won' ? '赢单' : '丢单'}商机原安排 · 待核实` : event.nature;
}
