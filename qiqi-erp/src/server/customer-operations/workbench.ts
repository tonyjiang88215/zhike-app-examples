import { readCommercial, type CommercialOpportunity, type CommercialRead } from './commercial.js';
import { allPages } from '../mappings/pages.js';
import { getRecord, listRecords, queryRecords, type WorkspaceRecord } from '../zhike-open-api.js';
import { projectCustomer, projectEvent, type OperatingCustomer, type OperatingEvent } from './model.js';
import { readTruthBatch, sourceFailure, type SourceStatus, type TruthSnapshot } from './truth.js';

export type OperatingDossier = OperatingCustomer & {
  /** 客户端目录先到时的展示状态；服务端完整读取不返回 true。 */
  contextLoading?: boolean;
  /** 首页仅包含状态摘要，任务及记录明细在选客后读取。 */
  summaryOnly?: boolean;
  truth: TruthSnapshot; events: OperatingEvent[];
  sourceStates: Record<OperatingEvent['kind'], SourceStatus>;
  opportunities: CommercialOpportunity[];
  opportunityStatus: SourceStatus;
  quoteStatus: CommercialRead['quoteStatus'];
  /** 兼容旧页面形状，不再从笔记提取。 */
  pendingConditions: string | null;
};
const objects = { task: 'tasks', note: 'notes', activity: 'activities' } as const;
function related(row: WorkspaceRecord, accountId: string) {
  const refs = row.values.related_records;
  return Array.isArray(refs) && refs.some(ref => ref && ref.objectSlug === 'accounts' && ref.recordId === accountId);
}
function event(row: WorkspaceRecord, kind: OperatingEvent['kind'], accountId: string) {
  const v = row.values;
  if (row.objectSlug !== objects[kind] || row.recordId !== v.id) throw new Error('operating_event_invalid');
  return projectEvent({ id: { [`${kind}Id`]: row.recordId }, relatedRecords: v.related_records,
    title: v.title, content: v.content, description: v.description, status: v.status,
    activityType: v.activity_type, summary: v.summary, startsAt: v.starts_at, dueAt: v.due_at, createdAt: v.created_at,
  }, kind, row.recordId, accountId);
}
/** 每个来源分页完整成功后投影；一个来源失败不清除其他独立来源。 */
export async function readOperatingWorkbench(input: { recordId?: string } = {}) {
  if (!input || Object.keys(input).some(key => key !== 'recordId') || input.recordId !== undefined && !/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)) throw new Error('operating_account_scope_invalid');
  const accounts = input.recordId ? [await getRecord('accounts', input.recordId)]
    : await allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) }));
  const customers = accounts.map(projectCustomer), ids = customers.map(c => c.id);
  if (input.recordId && (ids.length !== 1 || ids[0] !== input.recordId)) throw new Error('operating_account_identity_mismatch');
  if (new Set(ids).size !== ids.length) throw new Error('operating_account_duplicate');
  const truthPromise = readTruthBatch(ids);
  const commercialPromise = readCommercial(ids);
  const collections = await Promise.all((['task', 'note', 'activity'] as const).map(async kind => {
    try {
      const rows = await allPages(cursor => queryRecords(objects[kind], { limit: 100, ...(cursor ? { cursor } : {}) }));
      if (new Set(rows.map(row => row.recordId)).size !== rows.length) throw new Error('operating_event_duplicate');
      const byCustomer = new Map<string, OperatingEvent[]>();
      for (const c of customers) byCustomer.set(c.id, rows.filter(row => related(row, c.id)).map(row => event(row, kind, c.id)));
      return { kind, status: 'ready' as SourceStatus, byCustomer };
    } catch (error) { return { kind, status: sourceFailure(error), byCustomer: new Map<string, OperatingEvent[]>() }; }
  }));
  const [truth, commercial] = await Promise.all([truthPromise, commercialPromise]);
  return { items: customers.map(c => {
    const events = collections.flatMap(source => source.byCustomer.get(c.id) ?? []).map(e => input.recordId && e.kind !== 'task' ? { ...e, body: '', bodyRead: false } : e);
    return { ...c, truth: truth[c.id]!, events, actions: events.filter(e => e.kind === 'task'), context: null, opportunities: commercial.byCustomer.get(c.id) ?? [], opportunityStatus: commercial.opportunityStatus, quoteStatus: commercial.quoteStatus,
      sourceStates: Object.fromEntries(collections.map(source => [source.kind, source.status])) as OperatingDossier['sourceStates'],
      pendingConditions: null,
    };
  }), readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
}

/** 独立补充经营状态；不读取任务、笔记、沟通正文或报价。 */
export async function readOperatingSummary() {
  const accounts = await allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) }));
  const customers = accounts.map(projectCustomer), ids = customers.map(c => c.id);
  if (new Set(ids).size !== ids.length) throw new Error('operating_account_duplicate');
  const [truth, commercial] = await Promise.all([readTruthBatch(ids, 2), readCommercial(ids, { quotes: false })]);
  return { items: customers.map(c => ({ ...c, summaryOnly: true, truth: truth[c.id]!, events: [], actions: [], context: null,
    opportunities: commercial.byCustomer.get(c.id) ?? [], opportunityStatus: commercial.opportunityStatus,
    quoteStatus: commercial.quoteStatus, sourceStates: { task: 'unavailable', note: 'unavailable', activity: 'unavailable' },
    pendingConditions: null,
  } as OperatingDossier)), readAt: new Date().toISOString(), accessBasis: 'app-grant' as const };
}
