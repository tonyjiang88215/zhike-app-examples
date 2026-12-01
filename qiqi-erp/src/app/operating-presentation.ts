import type { OperatingCustomer, OperatingEvent } from '../server/customer-operations/model.js';

export const isOpenAction = (event: OperatingEvent) => event.kind === 'task' && ['Todo', 'In Progress'].includes(event.status ?? '');
export const actionFor = (customer: OperatingCustomer, role: string) => (customer.actions ?? [])
  .filter(isOpenAction).find(event => event.title.includes(role === 'cs' ? '客户成功' : '销售'))
  ?? (customer.actions ?? []).filter(isOpenAction).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))[0];
export function inQueue(customer: OperatingCustomer, queue: string, now: number) {
  if (queue === 'all') return true;
  if (queue === 'growth') return (customer.openOpportunityCount ?? 0) > 0;
  if (queue === 'coordinate') return (customer.overdueTaskCount ?? 0) > 0
    || (customer.actions ?? []).some(event => isOpenAction(event) && event.body.includes('协调'));
  return (customer.overdueTaskCount ?? 0) > 0 || (customer.actions ?? []).some(event =>
    isOpenAction(event) && event.date !== null && Number.isFinite(Date.parse(event.date)) && Date.parse(event.date) <= now + 7 * 86400000)
    || (!!customer.nextFollowupAt && Number.isFinite(Date.parse(customer.nextFollowupAt)) && Date.parse(customer.nextFollowupAt) <= now + 7 * 86400000);
}
export const concise = (value: string, max = 105) => value.length > max ? `${value.slice(0, max)}…` : value;
export function historyChart(events: OperatingEvent[]) {
  // 笔记创建日期不充当业务日期；已发生沟通与行动截止计划始终独立成系列。
  const dated = events.filter(event => event.kind !== 'note' && event.date && Number.isFinite(Date.parse(event.date)));
  const month = (event: OperatingEvent) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(new Date(event.date!));
  const labels = [...new Set(dated.map(month))].sort();
  return { labels, series: [
    { id: 'communication', label: '已发生沟通', values: labels.map(label => dated.filter(e => e.kind === 'activity' && month(e) === label).length) },
    { id: 'action', label: '行动截止计划', values: labels.map(label => dated.filter(e => e.kind === 'task' && month(e) === label).length) },
  ] };
}
