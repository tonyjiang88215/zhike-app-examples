import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import type { TruthFact } from '../../../server/customer-operations/truth.js';
import { directorScopeKey, type ArrangementData, type AttributionData, type DirectorEntry, type DirectorScope, type PremiseKey } from '../../../shared/director-records.js';
import { cooperationsFor, type Cooperation, type ManagementRole, type ProjectRead } from './lifecycle-model.js';
import type { Panel } from './records.js';
export type DirectorPage = 'reading' | 'portfolio' | 'client' | 'customer' | 'support' | 'revisit';
export const directorPages = { reading: '经营总览', portfolio: '客户', revisit: '管理安排' } as const;
export const themeLabels = { growth: '新合作与扩展', delivery: '履约与客户价值', renewal: '续期与深化', funds: '资金与投入' } as const;
export type DirectorTheme = keyof typeof themeLabels;
export type DirectorIssue = { id: string; accountId: string; title: string; trigger: string; theme: DirectorTheme; scope: DirectorScope;
  /** 精确来源只由原始关联决定；客户层事实不能靠关键词或名称归属合作。 */
  panel?: Panel; opportunityTitle?: string; due?: string | null; dueLabel?: string };
const classify = (text: string): DirectorTheme => /回款|结算|应收|收款|付款|开票/.test(text) ? 'funds' : /续约|续期|年度|到期/.test(text) ? 'renewal' : /交付|验收|实施|测试|成果|质量|上线/.test(text) ? 'delivery' : 'growth';
export function cooperationScope(item: Cooperation): DirectorScope { return { recordId: item.accountId, cooperation: item.ref }; }
export function latestArrangement(entries: DirectorEntry[], scope: DirectorScope) {
  return entries.find(e => e.data.kind === 'arrangement' && directorScopeKey(e.scope) === directorScopeKey(scope)) as (DirectorEntry & { data: ArrangementData }) | undefined;
}
export function latestCustomerArrangement(entries: DirectorEntry[], recordId: string) {
  return entries.find(e => e.scope.recordId === recordId && e.data.kind === 'arrangement') as (DirectorEntry & { data: ArrangementData }) | undefined;
}
/** 客户层人工核验只联看精确匹配的合作；原记录仍保留在客户层。 */
export function verifiedAttributions(entries: DirectorEntry[], scope: DirectorScope) {
  if (!scope.cooperation) return [];
  return entries.filter((e): e is DirectorEntry & { data: AttributionData } => e.scope.recordId === scope.recordId && e.scope.cooperation === null && e.data.kind === 'attribution' && e.data.status === 'verified' && e.data.verified && e.data.target !== null && directorScopeKey({ recordId: scope.recordId, cooperation: e.data.target }) === directorScopeKey(scope));
}
export function premiseChanges(previous: ArrangementData['basis']['premises'], current: ArrangementData['basis']['premises']) {
  return [...new Set([...Object.keys(previous), ...Object.keys(current)])].filter(k => (previous[k as PremiseKey] ?? '') !== (current[k as PremiseKey] ?? '')).map(key => ({ key: key as PremiseKey, before: previous[key as PremiseKey] ?? '', after: current[key as PremiseKey] ?? '' }));
}
function factIssue(customer: OperatingDossier, fact: TruthFact, index: number): DirectorIssue {
  return { id: `fact:${customer.id}:${JSON.stringify([fact.title, fact.occurredAt, fact.evidenceRefs])}`, accountId: customer.id, title: fact.title, trigger: fact.evidenceSummary || fact.title, theme: classify(fact.title + (fact.evidenceSummary ?? '')), scope: { recordId: customer.id, cooperation: null }, panel: { kind: 'fact', customer, title: fact.title, refs: fact.evidenceRefs } };
}
/** 仅组织来源事实，不制造经理决定、期限、共同认可或合作身份。 */
export function directorIssues(customers: OperatingDossier[], erp: Map<string, ErpCustomerSnapshot>, entries: DirectorEntry[], role: ManagementRole): DirectorIssue[] {
  const issues: DirectorIssue[] = [];
  for (const c of customers) {
    issues.push(...c.truth.facts.slice(0, 3).map((f, index) => factIssue(c, f, index)));
    for (const o of c.opportunities.slice(0, 2)) issues.push({ id: `opportunity:${c.id}:${o.id}`, accountId: c.id, title: o.name, trigger: o.description || o.businessContext?.requirement || o.businessContext?.decisionProcess || `商机阶段：${o.stage ?? '未提供'}。成功标准、采购条件与支持范围按本项核对。`, theme: classify(o.name), scope: { recordId: c.id, cooperation: { kind: 'opportunity', recordId: o.id } }, opportunityTitle: o.name });
    const e = erp.get(c.id);
    if (e?.overdueReceivables != null && e.overdueReceivables > 0) issues.push({ id: `funds:${c.id}`, accountId: c.id, title: '逾期收款计划需要核对', trigger: '当前客户存在来源显示逾期的收款计划，原因与合同/项目归属需分别核实。', theme: 'funds', scope: { recordId: c.id, cooperation: null }, panel: { kind: 'erp', customer: c, snapshot: e } });
    if (e?.overdueProjects != null && e.overdueProjects > 0) issues.push({ id: `delivery:${c.id}`, accountId: c.id, title: '来源项目进度需要复盘', trigger: `ERP显示 ${e.overdueProjects} 项逾期项目。进入实际合作核对剩余范围、障碍及客户成果。`, theme: 'delivery', scope: { recordId: c.id, cooperation: null }, panel: { kind: 'erp', customer: c, snapshot: e } });
    if (e?.contractExpiresAt) issues.push({ id: `renewal:${c.id}`, accountId: c.id, title: '服务期与后续合作需要对齐', trigger: '来源提供合同到期日期；本期价值、下一期范围与采购决定分别核对。', theme: 'renewal', scope: { recordId: c.id, cooperation: null }, due: e.contractExpiresAt, dueLabel: '来源合同到期', panel: { kind: 'erp', customer: c, snapshot: e } });
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.data.kind !== 'arrangement' && entry.data.kind !== 'attribution') continue;
    const key = directorScopeKey(entry.scope);
    if (seen.has(key) || !customers.some(c => c.id === entry.scope.recordId)) continue;
    seen.add(key);
    issues.unshift({ id: `arrangement:${entry.id}`, accountId: entry.scope.recordId, title: entry.data.kind === 'arrangement' ? entry.data.conclusion : entry.data.subject, trigger: entry.data.next, theme: entry.data.kind === 'attribution' ? 'delivery' : classify(entry.data.conclusion), scope: entry.scope, due: entry.data.due, dueLabel: '我方计划复查', opportunityTitle: entry.scope.cooperation ? entry.cooperationLabel : undefined });
  }
  const priority: DirectorTheme[] = role === 'sales' ? ['growth', 'renewal', 'funds', 'delivery'] : ['delivery', 'renewal', 'funds', 'growth'];
  return issues.sort((a, b) => priority.indexOf(a.theme) - priority.indexOf(b.theme));
}
export function managerQuestion(theme: DirectorTheme, role: ManagementRole) {
  const questions: Record<DirectorTheme, [string, string]> = {
    growth: ['追加投入前，哪些客户价值与采购条件要先核实？', '新增范围怎样产生客户成果，并保留已有履约支持？'],
    delivery: ['继续投入到哪一步，才能兑现已有承诺？', '客户实际取得了什么，当前障碍需要协调谁解决？'],
    renewal: ['哪些价值与决策条件，足以进入下一期合作？', '本期服务的成果、质量和体验，怎样支撑继续合作？'],
    funds: ['下一次投入前，哪些结算条件与资金归属要核对？', '交付与验收资料能支持核对哪项收款条件？'],
  };
  return questions[theme][role === 'sales' ? 0 : 1];
}
export function resolveDirectorCooperation(customer: OperatingDossier, projects: ProjectRead | null, scope: DirectorScope | null) {
  if (!scope?.cooperation || scope.recordId !== customer.id) return null;
  return cooperationsFor(customer, projects).find(c => directorScopeKey(cooperationScope(c)) === directorScopeKey(scope)) ?? null;
}
