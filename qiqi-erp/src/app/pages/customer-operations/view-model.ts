import type { OperatingDossier } from '../../../server/customer-operations/workbench.js';
import type { OperatingEvent } from '../../../server/customer-operations/model.js';
export const statusLabels = { ready: '资料已读取', partial: '部分资料可读', unavailable: '业务事实暂不可用', denied: '业务事实无读取权限' };
/** 只格式化平台的显式记录引用；正文内容不参与经营语义判断。 */
export function recordDisplayText(value: string) {
  return value.replace(/@\[([^\]\r\n]+)\]\((?:account|contact|opportunity|user|list|meeting_minutes|crm_email_processing_run):[A-Za-z0-9_-]+\)/g, '$1');
}
export function dayKey(value: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : null;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : value.replace(' ', 'T') + '+08:00';
  const date = new Date(normalized); if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}
export const dateLabel = (value: string | null) => dayKey(value) ?? (value ? '日期待核实' : '日期未提供');
export const money = (value: number | null | undefined) => value == null ? '未覆盖' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value / 10000) + ' 万元';
export const yuan = (value: number | null | undefined) => value == null ? '未覆盖' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value) + ' 元';
export const openTask = (e: OperatingEvent) => e.kind === 'task' && ['Todo', 'In Progress'].includes(e.status ?? '');
export function tasks(c: OperatingDossier) {
  return c.events.filter(openTask)
    .sort((a, b) => (dayKey(a.date) ?? '9999').localeCompare(dayKey(b.date) ?? '9999') || a.id.localeCompare(b.id));
}
export const matchesQuery = (name: string, code: string | null | undefined, query: string) => [name, code].some(value => value?.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
