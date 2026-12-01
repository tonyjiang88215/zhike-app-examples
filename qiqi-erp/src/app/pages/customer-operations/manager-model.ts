import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { ErpCustomerSnapshot } from '../../../server/customer-operations/erp-source.js';
import { matchesQuery } from './view-model.js';
export const managementThemes = [
  { id: 'facts', label: '关键事实', description: '当前状态与有依据的业务变化' },
  { id: 'commercial', label: '商机与报价', description: '关联商机与当前成员报价版本' },
  { id: 'tasks', label: '待办协同', description: '已有任务与下一步执行' },
  { id: 'records', label: '经营记录', description: '客户沟通与普通经营笔记' },
] as const;
export type ManagementTheme = typeof managementThemes[number]['id'];
export type ManagementFilter = { query: string; theme: ManagementTheme | 'all' | 'uncovered'; sort: 'source' | 'name' | 'contract' };
export const initialManagementFilter: ManagementFilter = { query: '', theme: 'all', sort: 'source' };
/** 仅按实际可读来源定位；不从标题、笔记标签或关键词推断客户阶段与价值。 */
export function managerProjection(c: OperatingDossier) {
  const readable = !c.contextLoading && ['ready', 'partial'].includes(c.truth.status);
  const facts = readable ? c.truth.facts : [];
  const current = readable ? c.truth.currentState : null;
  const ongoing = readable ? c.truth.ongoingStates : [];
  const contacts = readable ? c.truth.contactDynamics : [];
  const note = c.sourceStates.note === 'ready' ? c.events.filter(e => e.kind === 'note').sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id))[0] : undefined;
  const themes: ManagementTheme[] = [];
  if (facts.length || current || ongoing.length) themes.push('facts');
  if (c.opportunityStatus === 'ready' && c.opportunities?.length) themes.push('commercial');
  if (c.sourceStates.task === 'ready' && c.events.some(e => e.kind === 'task' && ['Todo', 'In Progress'].includes(e.status ?? ''))) themes.push('tasks');
  if (c.events.some(e => e.kind !== 'task' && c.sourceStates[e.kind] === 'ready')) themes.push('records');
  if (c.summaryOnly && c.nextFollowupAt && !themes.includes('tasks')) themes.push('tasks');
  if (c.summaryOnly && (c.activityCount ?? 0) > 0 && !themes.includes('records')) themes.push('records');
  const headline = current?.text ?? facts[0]?.title ?? null;
  return { headline, summary: facts[0]?.evidenceSummary ?? null, conditions: ongoing.map(s => s.text).join('；') || null,
    status: c.contextLoading ? '资料读取中' : readable ? (facts.length ? facts.length + ' 条关键事实' : current || ongoing.length ? '当前状态已读取' : '暂无可读关键事实') : '关键事实暂未读取',
    themes, note, roles: contacts.map(c => [c.name, c.title].filter(Boolean).join(' · ')).filter(Boolean).join('；') || null,
    change: headline, evidenceRefs: current?.evidenceRefs ?? facts[0]?.evidenceRefs ?? [] };
}
export function filterManagementCustomers(items: OperatingDossier[], erp: Map<string, ErpCustomerSnapshot>, filter: ManagementFilter) {
  const selected = items.filter(c => matchesQuery(c.name, erp.get(c.id)?.customerCode, filter.query)).filter(c => {
    const p = managerProjection(c);
    return (filter.theme === 'all' || (filter.theme === 'uncovered' ? !p.themes.length : p.themes.includes(filter.theme) || c.summaryOnly && ['tasks', 'records'].includes(filter.theme)));
  });
  return filter.sort === 'name' ? selected.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')) : filter.sort === 'contract'
    ? selected.sort((a, b) => (erp.get(b.id)?.contractGross ?? -1) - (erp.get(a.id)?.contractGross ?? -1)) : selected;
}
/** 相对天数保留来源快照原值，不转换成实时倒计时。 */
export function sourceContractStatus(value: string | null | undefined) {
  if (!value) return '尚未提供';
  const match = /^(\d{4}-\d{2}-\d{2})(\d+)天后到期$/.exec(value);
  return match ? `${match[1]} · 快照时距到期 ${match[2]} 天` : value;
}
