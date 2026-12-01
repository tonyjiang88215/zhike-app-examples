import type { WorkspaceRecord } from '../zhike-open-api.js';

export type OperatingCustomer = {
  id: string; name: string; ownerId: string | null;
  activityCount: number | null; lastActivityAt: string | null;
  nextFollowupAt: string | null; overdueTaskCount: number | null;
  contactCount: number | null; openOpportunityCount: number | null;
  context?: OperatingContext | null;
  actions?: OperatingEvent[];
};
export type OperatingContext = {
  goal: string | null; goalStatus: string | null; valueEvidence: string | null;
  keyRoles: string | null; latestChange: string | null;
};
export type OperatingEvent = {
  id: string; kind: 'activity' | 'task' | 'note'; title: string;
  /** false 表示仅交付标题和时间，正文需按记录回读。 */
  bodyRead?: boolean;
  body: string; date: string | null; status: string | null;
  /** 来源明确提供的客户/商机关联；缺失时只能作为客户背景。 */
  relatedRecords?: { objectSlug: 'accounts' | 'opportunities'; recordId: string }[];
};
export type RecordIndex = {
  version: 1;
  sourcePolicy: { crm: string; erp: string };
  customers: Record<string, { noteIds: string[]; activityIds: string[]; taskIds: string[] }>;
};
export const INDEX_KEY = 'customer-operations-record-index';

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : null;
export function projectCustomer(record: WorkspaceRecord): OperatingCustomer {
  if (record.objectSlug !== 'accounts' || !record.recordId || !record.displayLabel) throw new Error('operating_account_invalid');
  const v = record.values;
  return { id: record.recordId, name: record.displayLabel, ownerId: text(v.owner_id),
    activityCount: count(v.summary_activity_count), lastActivityAt: text(v.summary_last_activity_at),
    nextFollowupAt: text(v.summary_next_followup_at), overdueTaskCount: count(v.summary_overdue_task_count),
    contactCount: count(v.summary_contact_count), openOpportunityCount: count(v.summary_open_opportunity_count) };
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20 || value.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
    || new Set(value).size !== value.length) throw new Error('operating_index_invalid');
  return [...value];
}
export function parseIndex(value: unknown): RecordIndex | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_index_invalid');
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || !v.customers || typeof v.customers !== 'object' || Array.isArray(v.customers)
    || Object.keys(v.customers).length > 100 || !v.sourcePolicy || typeof v.sourcePolicy !== 'object') throw new Error('operating_index_invalid');
  const p = v.sourcePolicy as Record<string, unknown>;
  if (!text(p.crm) || !text(p.erp)) throw new Error('operating_index_invalid');
  const customers: RecordIndex['customers'] = Object.create(null);
  const seen = new Set<string>();
  for (const [key, raw] of Object.entries(v.customers)) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(key) || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('operating_index_invalid');
    const row = raw as Record<string, unknown>;
    const index = { noteIds: ids(row.noteIds), activityIds: ids(row.activityIds), taskIds: ids(row.taskIds) };
    for (const [kind, values] of Object.entries(index)) for (const id of values) {
      const identity = `${kind}:${id}`;
      if (seen.has(identity)) throw new Error('operating_index_duplicate');
      seen.add(identity);
      if (seen.size > 250) throw new Error('operating_index_too_large');
    }
    customers[key] = index;
  }
  return { version: 1, sourcePolicy: { crm: p.crm as string, erp: p.erp as string }, customers };
}

/** 引用不是授权；每次按正式 API 回读，并核对当前客户关联。 */
export function projectEvent(value: unknown, kind: OperatingEvent['kind'], expectedId: string, accountId: string): OperatingEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_event_invalid');
  const row = value as Record<string, unknown>;
  const identity = row.id as Record<string, unknown> | undefined;
  if (!identity || identity[`${kind}Id`] !== expectedId || !Array.isArray(row.relatedRecords)
    || !row.relatedRecords.some(ref => ref && typeof ref === 'object' && ref.objectSlug === 'accounts' && ref.recordId === accountId)) {
    throw new Error('operating_event_customer_mismatch');
  }
  const activityTitles: Record<string, string> = { meeting: '客户会议', call: '电话沟通', email: '邮件沟通' };
  const activityType = text(row.activityType) ?? '';
  const title = kind === 'activity' ? (Object.hasOwn(activityTitles, activityType) ? activityTitles[activityType] : '客户沟通') : text(row.title);
  if (!title) throw new Error('operating_event_invalid');
  return { id: expectedId, kind, title,
    relatedRecords: row.relatedRecords.filter(ref => ref && typeof ref === 'object'
      && ['accounts', 'opportunities'].includes(ref.objectSlug) && typeof ref.recordId === 'string'
      && /^[A-Za-z0-9_-]{1,100}$/.test(ref.recordId)).map(ref => ({ objectSlug: ref.objectSlug, recordId: ref.recordId })),
    body: text(kind === 'activity' ? row.summary : kind === 'note' ? row.content : row.description) ?? '',
    date: text(kind === 'activity' ? row.startsAt : kind === 'task' ? row.dueAt : row.createdAt),
    status: kind === 'task' ? text(row.status) : null };
}
