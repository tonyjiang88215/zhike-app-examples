import type { CustomerBusinessView } from './business-data.js';
import type { DataPage, WorkspaceRecord } from './zhike-open-api.js';

export type CustomerBusinessInput = {
  /** 仅由产品 Host 提供的当前客户；优先于名称或候选引用。 */
  subject?: { object: string; recordId: string };
  /** 智客客户名称，不是 ERP 名称。 */
  customerQuery?: string;
  /** 上一次获权查询返回、经用户确认的智客客户 ID；仍须公开 API 复验。 */
  customerReference?: string;
  level?: 'summary' | 'financial';
  forceRefresh?: boolean;
  show?: boolean;
};
type LocatorPorts = {
  get(recordId: string): Promise<WorkspaceRecord>;
  query(name: string): Promise<DataPage<WorkspaceRecord>>;
};
const ID = /^[A-Za-z0-9_-]{1,100}$/;
function verifiedRecord(record: WorkspaceRecord, expected?: string) {
  if (record.objectSlug !== 'accounts' || !ID.test(record.recordId) || (expected && expected !== record.recordId)) {
    throw new Error('customer_action_record_mismatch');
  }
  return record;
}
/** 定位只使用个人获权的智客查询，未选定前不触碰 ERP 或 Link。 */
export async function resolveCustomerBusinessSubject(input: CustomerBusinessInput, ports: LocatorPorts) {
  if (input.subject && (input.subject.object !== 'accounts' || !ID.test(input.subject.recordId))) {
    throw new Error('customer_action_subject_invalid');
  }
  const id = input.subject?.recordId ?? input.customerReference;
  if (id !== undefined) {
    if (!ID.test(id)) throw new Error('customer_action_subject_invalid');
    return { status: 'ready' as const, record: verifiedRecord(await ports.get(id), id), candidates: [] };
  }
  const query = input.customerQuery?.trim();
  if (!query) return { status: 'needs-selection' as const, candidates: [] };
  if (query.length > 100) throw new Error('customer_action_query_invalid');
  const page = await ports.query(query);
  if (!Array.isArray(page.items) || page.items.length > 5) throw new Error('customer_action_query_invalid');
  const records = page.items.map(record => verifiedRecord(record));
  if (new Set(records.map(record => record.recordId)).size !== records.length) throw new Error('customer_action_query_invalid');
  const candidates = records.map(record => ({ reference: record.recordId, name: record.displayLabel.slice(0, 200) }));
  if (!page.nextCursor && records.length === 1 && records[0]!.displayLabel === query) {
    return { status: 'ready' as const, record: records[0]!, candidates: [] };
  }
  return { status: !records.length && !page.nextCursor ? 'not-found' as const : 'needs-selection' as const, candidates };
}

/** 模型与 Renderer 共用此有界结果；不交付原始单据、人员信息或内部关联 ID。 */
export function projectCustomerBusiness(source: CustomerBusinessView, level: 'summary' | 'financial') {
  const base = { level, customer: { recordId: source.recordId, name: source.accountName.slice(0, 200) },
    asOfDate: source.asOfDate, capturedAt: source.cacheInfo?.capturedAt ?? '', cacheHit: source.cacheInfo?.hit ?? false,
    costComplete: false as const };
  if (source.dataVisibility !== 'visible') return { ...base, status: 'not-visible' as const,
    warnings: ['当前企企人员无法读取此客户，未返回经营金额。'] };
  const detail = source.financialSnapshot;
  if (level === 'financial' && (!detail || detail.status !== 'ready' || detail.recordId !== source.recordId)) {
    throw new Error('customer_financial_scope_mismatch');
  }
  if (detail && (detail.currencies.length > 20 || detail.projects.length > 20 || detail.projects.some(project => project.currencies.length > 20))) throw new Error('customer_action_result_limit');
  const warnings = ['仅包含当前成员在企企中可见的客户经营数据。', '成本来源不完整，不代表完整客户利润或毛利率。'];
  if (source.note) warnings.push(source.note.slice(0, 600));
  if (detail?.sharedCount) warnings.push(`包含${detail.sharedCount}个共享或归属不明项目，其投入不可全额归属此客户。`);
  if (detail?.unassignedIncomeCount) warnings.push(`有${detail.unassignedIncomeCount}条收入未分配到项目。`);
  if (detail) for (const [name, state] of Object.entries(detail.sources)) {
    if (state.status !== 'ready') warnings.push(`${name}来源不可用，相关金额不能视为零。`);
  }
  return { ...base, status: 'ready' as const, currencyCode: source.currencyCode,
    projectCount: source.projectCount, contractCount: source.contractCount,
    contractAmount: source.contractAmount, invoicedAmount: source.invoicedAmount,
    receivedAmount: source.receivedAmount, outstandingAmount: source.outstandingAmount, overdueAmount: source.overdueAmount,
    warnings: warnings.slice(0, 16),
    ...(detail ? { financial: detail.currencies.map(currency => ({ currencyCode: currency.currencyCode,
      ...(detail.sources.income?.status === 'ready' ? { income: currency.income } : {}),
      ...(detail.sources.invoice?.status === 'ready' ? { invoice: currency.invoice } : {}),
      ...(detail.sources.receipt?.status === 'ready' ? { receipt: currency.receipt } : {}),
      ...(currency.ledgerNet === null ? {} : { ledgerNet: currency.ledgerNet }) })),
      projects: detail.projects.map(project => ({ name: project.label.slice(0, 200), shared: project.shared,
        ownershipUnknown: project.ownershipUnknown, currencies: project.currencies.map(currency => ({
          currencyCode: currency.currencyCode, knownInvestment: currency.investment,
          hours: currency.hours, laborUnpriced: currency.laborUnpriced,
        })) })),
      sharedProjectCount: detail.sharedCount, unassignedIncomeCount: detail.unassignedIncomeCount,
    } : {}),
  };
}
