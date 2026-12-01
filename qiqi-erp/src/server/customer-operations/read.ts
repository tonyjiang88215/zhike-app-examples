import { getSetting, ZHIKE_API_TOKEN } from '@77-zhike/app-sdk/server';
import { getRecord, listRecords, queryRecords, OpenApiDataError } from '../zhike-open-api.js';
import { allPages } from '../mappings/pages.js';
import { ZHIKE_OPEN_API_BASE } from '../platform-endpoints.js';
import { INDEX_KEY, parseIndex, projectCustomer, projectEvent, type OperatingEvent } from './model.js';

// 复用正式 Records Query：按资源和 ID 集合读取，不逐条请求、不缓存授权。
async function readEvents(references: { kind: OperatingEvent['kind']; id: string; accountId: string }[]) {
  const values: OperatingEvent[] = new Array(references.length);
  const batches: { kind: OperatingEvent['kind']; positions: number[] }[] = [];
  for (const kind of ['note', 'task', 'activity'] as const) {
    const positions = references.flatMap((ref, position) => ref.kind === kind ? [position] : []);
    for (let start = 0; start < positions.length; start += 100) batches.push({ kind, positions: positions.slice(start, start + 100) });
  }
  let next = 0;
  let failed = false;
  let failure: unknown;
  const worker = async () => {
    while (!failed) {
      const batch = batches[next++];
      if (!batch) return;
      try {
        const objectSlug = batch.kind === 'activity' ? 'activities' : batch.kind === 'task' ? 'tasks' : 'notes';
        const requested = new Map(batch.positions.map(position => {
          const ref = references[position];
          if (!ref) throw new Error('operating_event_batch_invalid');
          return [ref.id, position] as const;
        }));
        if (requested.size !== batch.positions.length) throw new Error('operating_event_batch_duplicate');
        const rows = await allPages(cursor => queryRecords(objectSlug, {
          filter: { $and: [{ field: 'id', operator: 'in', value: [...requested.keys()] }] }, limit: 100,
          ...(cursor ? { cursor } : {}),
        }));
        const seen = new Set<string>();
        for (const row of rows) {
          const position = requested.get(row.recordId);
          if (row.objectSlug !== objectSlug || position === undefined || seen.has(row.recordId)
            || !row.values || row.values.id !== row.recordId) throw new Error('operating_event_batch_invalid');
          seen.add(row.recordId);
          const v = row.values, ref = references[position];
          if (!ref) throw new Error('operating_event_batch_invalid');
          values[position] = projectEvent({
            id: { [`${batch.kind}Id`]: row.recordId }, relatedRecords: v.related_records,
            title: v.title, content: v.content, description: v.description, status: v.status,
            activityType: v.activity_type, summary: v.summary, startsAt: v.starts_at,
            dueAt: v.due_at, createdAt: v.created_at,
          }, batch.kind, ref.id, ref.accountId);
        }
        if (seen.size !== requested.size) throw new Error('operating_event_batch_incomplete');
      } catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
  };
  // 最多三个资源批次并行；任何失败均等待在途结束，再拒绝整批结果。
  await Promise.all(Array.from({ length: Math.min(3, batches.length) }, worker));
  if (failed) throw failure;
  return values;
}

export type OperatingCustomersInput = { directoryOnly?: boolean; recordIds?: string[] };
export async function readOperatingCustomers(input?: OperatingCustomersInput) {
  if (input != null && (typeof input !== 'object' || Array.isArray(input)
    || (input.directoryOnly !== undefined && typeof input.directoryOnly !== 'boolean'))) throw new Error('operating_account_scope_invalid');
  if (input?.recordIds && (!Array.isArray(input.recordIds) || input.recordIds.length < 1 || input.recordIds.length > 9
    || new Set(input.recordIds).size !== input.recordIds.length
    || input.recordIds.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id)))) throw new Error('operating_account_scope_invalid');
  if (input?.directoryOnly && input.recordIds) throw new Error('operating_account_scope_invalid');
  const records = await allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) }));
  if (new Set(records.map(row => row.recordId)).size !== records.length) throw new Error('operating_account_duplicate');
  const requested = input?.recordIds ? new Set(input.recordIds) : null;
  const items = records.filter(row => !requested || requested.has(row.recordId)).map(projectCustomer);
  if (requested && items.length !== requested.size) throw new Error('operating_account_unavailable');
  if (input?.directoryOnly) return { items: items.map(customer => ({ ...customer, context: null, actions: [] as OperatingEvent[], contextRead: false })),
    readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
  const index = parseIndex((await getSetting(INDEX_KEY)).value);
  const events = new Map<string, OperatingEvent[]>();
  const pending = items.flatMap(customer => {
    const refs = index?.customers[customer.id];
    if (!refs) return [];
    return [
      ...refs.noteIds.map(id => ({ kind: 'note' as const, id, accountId: customer.id })),
      ...refs.taskIds.map(id => ({ kind: 'task' as const, id, accountId: customer.id })),
    ];
  });
  const values = await readEvents(pending);
  values.forEach((value, i) => {
    const ref = pending[i];
    if (!ref) throw new Error('operating_event_batch_invalid');
    events.set(ref.accountId, [...(events.get(ref.accountId) ?? []), value]);
  });
  return { items: items.map(customer => ({ ...customer, context: null,
    actions: (events.get(customer.id) ?? []).filter(event => event.kind === 'task'), contextRead: true })),
    readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
}

export async function readEvent(kind: OperatingEvent['kind'], id: string, accountId: string) {
  const path = kind === 'activity' ? 'activities' : kind === 'task' ? 'tasks' : 'notes';
  const response = await fetch(`${ZHIKE_OPEN_API_BASE}/${path}/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${ZHIKE_API_TOKEN}`, accept: 'application/json' },
  });
  if (!response.ok) throw new OpenApiDataError(response.status, 'operating_event_read_failed', null);
  return projectEvent(await response.json(), kind, id, accountId);
}

export async function readOperatingCustomer(input: { recordId: string }) {
  if (!input || typeof input.recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)) throw new Error('record_id_invalid');
  // 客户必须先按安装凭据读取成功；配置中的 ID 不授予读取资格。
  const record = await getRecord('accounts', input.recordId);
  if (record.recordId !== input.recordId) throw new Error('operating_account_identity_mismatch');
  const customer = projectCustomer(record);
  const setting = await getSetting(INDEX_KEY);
  const index = parseIndex(setting.value);
  const references = index && Object.hasOwn(index.customers, customer.id) ? index.customers[customer.id] : undefined;
  const events: OperatingEvent[] = [];
  if (references) {
    // 最多60条；不做忽略失败的部分结果，不把无法读取标为不存在。
    const pending: { kind: OperatingEvent['kind']; id: string; accountId: string }[] = [
      ...references.activityIds.map(id => ({ kind: 'activity' as const, id })),
      ...references.taskIds.map(id => ({ kind: 'task' as const, id })),
      ...references.noteIds.map(id => ({ kind: 'note' as const, id })),
    ].map(ref => ({ ...ref, accountId: customer.id }));
    events.push(...await readEvents(pending));
  }
  return { customer, events, historyCoverage: references ? 'indexed' as const : 'not-configured' as const,
    sourcePolicy: index?.sourcePolicy ?? null, readAt: new Date().toISOString() };
}
