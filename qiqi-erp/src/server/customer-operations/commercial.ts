import { getCurrentUser } from '@77-zhike/app-sdk/server';
import { allPages } from '../mappings/pages.js';
import { listObjects, getObjectSchema, getRecord, queryRecords, type WorkspaceRecord } from '../zhike-open-api.js';
import { sourceFailure, type SourceStatus } from './truth.js';
import { getDirectorFields, directorClues } from './director-fields.js';

export type QuoteProgress = {
  id: string; objectSlug: string; title: string; currency: 'CNY' | 'USD';
  /** 十进制分字符串，避免金额浮点转换丢失精度。 */
  totalCents: string; savedAt: string; validUntil: string | null; state: 'ready' | 'pending';
};
export type CommercialOpportunity = {
  id: string; name: string; stage: string | null; amount: number | null; closeDate: string | null;
  /** 只消费公开生命周期枚举；缺失不从可改名的阶段标签推导开放或关闭。 */
  lifecycle?: 'open' | 'won' | 'lost' | null;
  description: string | null; quotes: QuoteProgress[];
  /** 管理员绑定的独立候选字段；不会作为客户共同标准或采购确认。 */
  /** 已有商机自定义属性的原始记录，不自动转为共同确认或实际成果。 */
  businessContext?: { requirement: string | null; background: string | null; stakeholders: string | null; decisionProcess: string | null; nextAction: string | null; nextDate: string | null };
  aiClues?: { conditions: string | null; success: string | null };
};
export type CommercialRead = {
  opportunityStatus: SourceStatus;
  /** not-configured 表示未找到兼容报价对象，不代表客户未报价。 */
  quoteStatus: SourceStatus | 'not-configured';
  byCustomer: Map<string, CommercialOpportunity[]>;
};
const text = (v: unknown) => typeof v === 'string' && v.trim() ? v : null;
const quoteFields = ['name', 'quote_member_id', 'quote_state', 'quote_total_cents', 'quote_currency', 'quote_saved_at', 'quote_valid_until', 'quote_opportunity_id', 'quote_source_id'];
function unique(rows: WorkspaceRecord[], slug: string) {
  if (new Set(rows.map(r => r.recordId)).size !== rows.length || rows.some(r => r.objectSlug !== slug || !r.recordId)) throw new Error('operating_commercial_identity_invalid');
}
function projectOpportunity(row: WorkspaceRecord, stageLabels: Map<string, string>, fields: Awaited<ReturnType<typeof getDirectorFields>> | null) {
  const v = row.values;
  if (!row.displayLabel || v.id !== row.recordId) throw new Error('operating_opportunity_invalid');
  const opportunity: CommercialOpportunity = { id: row.recordId, name: row.displayLabel,
    lifecycle: ['open', 'won', 'lost'].includes(String(v.lifecycle_status)) ? v.lifecycle_status as 'open' | 'won' | 'lost' : null,
    stage: typeof v.stage === 'string' ? stageLabels.get(v.stage) ?? null : null,
    amount: typeof v.amount === 'number' && Number.isFinite(v.amount) ? v.amount : null,
    closeDate: text(v.close_date), description: text(v.description), quotes: [], businessContext: { requirement: text(v.requirement_summary), background: text(v.project_background), stakeholders: text(v.key_stakeholders), decisionProcess: text(v.decision_process), nextAction: text(v.next_milestone), nextDate: text(v.next_milestone_at) }, ...(fields ? { aiClues: directorClues(v, fields) } : {}) };
  return opportunity;
}
/** 已明确合作身份的复盘直接读取该商机，不再查询客户的全部商机。 */
export async function readCommercialOpportunity(accountId: string, opportunityId: string) {
  const [row, schema, fields] = await Promise.all([getRecord('opportunities', opportunityId), getObjectSchema('opportunities').catch(() => null), getDirectorFields().catch(() => null)]);
  if (row.objectSlug !== 'opportunities' || row.recordId !== opportunityId || row.values.account_id !== accountId) throw new Error('operating_opportunity_scope_mismatch');
  const stageLabels = new Map((schema?.fields.find(f => f.fieldSlug === 'stage')?.options ?? []).map(o => [o.value, o.label]));
  return projectOpportunity(row, stageLabels, fields);
}
/** 只读已有商机与报价摘要；报价保留报价搭档 App 的当前成员范围。 */
export async function readCommercial(accountIds: string[], options: { quotes?: boolean } = {}): Promise<CommercialRead> {
  const result: CommercialRead = { opportunityStatus: 'unavailable', quoteStatus: 'unavailable', byCustomer: new Map(accountIds.map(id => [id, []])) };
  if (!accountIds.length) return result;
  const byOpportunity = new Map<string, CommercialOpportunity>();
  try {
    // 目录与配置不依赖商机结果；在真实Query等待期间并行读取。
    const [rows, schema, fields] = await Promise.all([
      (async () => {
        const rows: WorkspaceRecord[] = [];
        for (let start = 0; start < accountIds.length; start += 100) rows.push(...await allPages(cursor => queryRecords('opportunities', { filter: { $and: [{ field: 'account_id', operator: 'in', value: accountIds.slice(start, start + 100) }] }, limit: 100, ...(cursor ? { cursor } : {}) })));
        return rows;
      })(),
      getObjectSchema('opportunities').catch(() => null),
      getDirectorFields().catch(() => null),
    ]);
    unique(rows, 'opportunities');
    const selected = rows.filter(row => typeof row.values.account_id === 'string' && result.byCustomer.has(row.values.account_id));
    // 缺少关联字段时，无法证明完整范围；不将权限缺失伪装成没有商机。
    if (rows.some(row => !Object.hasOwn(row.values, 'account_id'))) throw new Error('operating_opportunity_relation_unavailable');
    const stageLabels = new Map((schema?.fields.find(f => f.fieldSlug === 'stage')?.options ?? []).map(o => [o.value, o.label]));
    for (const row of selected) {
      const v = row.values, opportunity = projectOpportunity(row, stageLabels, fields);
      byOpportunity.set(row.recordId, opportunity); result.byCustomer.get(v.account_id as string)!.push(opportunity);
    }
    result.opportunityStatus = 'ready';
  } catch (error) { result.opportunityStatus = sourceFailure(error); result.byCustomer = new Map(accountIds.map(id => [id, []])); return result; }
  if (options.quotes === false || !byOpportunity.size) return result;
  try {
    const member = getCurrentUser().workspaceMemberId;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(member)) throw new Error('operating_quote_member_unavailable');
    const directory = await listObjects();
    const candidates = directory.items.filter(o => o.origin === 'custom' && /^quotes_[a-f0-9]{32}$/.test(o.objectSlug));
    const compatible: string[] = [];
    let supportsBatch = false;
    for (const object of candidates) {
      const schema = await getObjectSchema(object.objectSlug);
      if (schema.object.objectSlug !== object.objectSlug || schema.object.origin !== 'custom') throw new Error('operating_quote_schema_invalid');
      if (quoteFields.every(slug => schema.fields.some(f => f.fieldSlug === slug && f.recordReadable && f.valueType === 'text'))
        && ['quote_member_id', 'quote_opportunity_id'].every(slug => schema.fields.find(f => f.fieldSlug === slug)?.recordFilterOperators?.includes('eq'))) { compatible.push(object.objectSlug); supportsBatch = schema.fields.find(f => f.fieldSlug === 'quote_opportunity_id')?.recordFilterOperators?.includes('in') ?? false; }
    }
    if (!compatible.length) { result.quoteStatus = 'not-configured'; return result; }
    if (compatible.length !== 1) throw new Error('operating_quote_binding_ambiguous');
    const slug = compatible[0]!;
    const projected: { opportunity: CommercialOpportunity; quote: QuoteProgress }[] = [];
    // 有 in 能力时按商机集合批量查询；旧接口最多三路，不串行逐商机等待。
    const opportunities = [...byOpportunity.values()], groups: CommercialOpportunity[][] = [];
    const size = supportsBatch ? 100 : 1;
    for (let start = 0; start < opportunities.length; start += size) groups.push(opportunities.slice(start, start + size));
    let next = 0;
    const failures: unknown[] = [];
    await Promise.all(Array.from({ length: Math.min(3, groups.length) }, async () => {
      while (!failures.length) {
        const group = groups[next++]; if (!group) return;
        try {
          const scoped = new Map(group.map(o => [o.id, o]));
          const rows = await allPages(cursor => queryRecords(slug, { filter: { $and: [
            { field: 'quote_member_id', operator: 'eq', value: member },
            { field: 'quote_opportunity_id', operator: supportsBatch ? 'in' : 'eq', value: supportsBatch ? [...scoped.keys()] : group[0]!.id },
          ] }, limit: 100, ...(cursor ? { cursor } : {}) }));
          unique(rows, slug);
          for (const row of rows) {
            const v = row.values, opportunity = typeof v.quote_opportunity_id === 'string' ? scoped.get(v.quote_opportunity_id) : undefined;
            if (v.quote_member_id !== member || !opportunity || !['ready', 'pending'].includes(String(v.quote_state))
              || !['CNY', 'USD'].includes(String(v.quote_currency)) || typeof v.quote_total_cents !== 'string' || !/^\d{1,18}$/.test(v.quote_total_cents)
              || !text(v.name) || !text(v.quote_saved_at) || !Number.isFinite(Date.parse(v.quote_saved_at as string))) throw new Error('operating_quote_invalid');
            projected.push({ opportunity, quote: { id: row.recordId, objectSlug: slug, title: v.name as string, currency: v.quote_currency as QuoteProgress['currency'],
              totalCents: v.quote_total_cents, savedAt: v.quote_saved_at as string, validUntil: text(v.quote_valid_until), state: v.quote_state as QuoteProgress['state'] } });
          }
        } catch (error) { failures.push(error); }
      }
    }));
    if (failures.length) throw failures[0];
    for (const { opportunity, quote } of projected) opportunity.quotes.push(quote);
    for (const o of byOpportunity.values()) o.quotes.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id));
    result.quoteStatus = 'ready';
  } catch (error) { result.quoteStatus = sourceFailure(error); }
  return result;
}
