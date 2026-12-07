import type { CustomerBusinessView } from './business-data.js';

export type ErpCustomerRecord = {
  id: string;
  code: string;
  name: string;
};

export type CustomerBusinessInput = {
  /** 企企客户名称或编码关键字。 */
  customerQuery?: string;
  /** 本 Action 返回并经用户确认的企企 ERP Customer.id。 */
  customerReference?: string;
  level?: 'summary' | 'financial';
  forceRefresh?: boolean;
  show?: boolean;
};

type LocatorPorts = {
  get(customerId: string): Promise<ErpCustomerRecord | null>;
  query(keyword: string): Promise<{ items: ErpCustomerRecord[]; hasMore: boolean }>;
};

const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** 直接按当前成员可见的企企 ERP Customer 档案定位客户，不依赖任何 CRM 对象。 */
export async function resolveCustomerBusinessSubject(input: CustomerBusinessInput, ports: LocatorPorts) {
  if (input.customerReference !== undefined) {
    if (!ID.test(input.customerReference)) throw new Error('customer_action_subject_invalid');
    const found = await ports.get(input.customerReference);
    if (!found || found.id !== input.customerReference) {
      return { status: 'not-found' as const, candidates: [] };
    }
    return { status: 'ready' as const, record: found, candidates: [] };
  }
  const query = input.customerQuery?.trim();
  if (!query) return { status: 'needs-selection' as const, candidates: [] };
  if (query.length > 100) throw new Error('customer_action_query_invalid');
  const page = await ports.query(query);
  const candidates = page.items.slice(0, 5).map(record => ({
    reference: record.id,
    name: (record.code ? `${record.name}（${record.code}）` : record.name).slice(0, 200),
  }));
  if (!page.hasMore && page.items.length === 1 && (page.items[0]!.name === query || page.items[0]!.code === query)) {
    return { status: 'ready' as const, record: page.items[0]!, candidates: [] };
  }
  return { status: !page.items.length && !page.hasMore ? 'not-found' as const : 'needs-selection' as const, candidates };
}

export function projectCustomerBusiness(source: CustomerBusinessView, level: 'summary' | 'financial') {
  const base = {
    level,
    customer: { recordId: source.recordId, name: source.accountName.slice(0, 200) },
    asOfDate: source.asOfDate,
    capturedAt: source.financialSnapshot?.asOf ?? '',
    cacheHit: false,
    costComplete: false as const,
  };
  if (source.dataVisibility !== 'visible') {
    return { ...base, status: 'not-visible' as const, warnings: ['当前企企人员无法读取此客户，未返回经营金额。'] };
  }
  const detail = source.financialSnapshot;
  if (level === 'financial' && (!detail || detail.status !== 'ready' || detail.recordId !== source.recordId)) {
    throw new Error('customer_financial_scope_mismatch');
  }
  if (detail && (detail.currencies.length > 20 || detail.projects.length > 100 || detail.projects.some(project => project.currencies.length > 20))) {
    throw new Error('customer_action_result_limit');
  }
  const warnings = ['仅包含当前成员在企企中可见的客户经营数据。', '成本来源不完整，不代表完整客户利润或毛利率。'];
  if (source.note) warnings.push(source.note.slice(0, 600));
  if (detail?.sharedCount) warnings.push(`包含${detail.sharedCount}个共享或归属不明项目，其投入不可全额归属此客户。`);
  if (detail?.unassignedIncomeCount) warnings.push(`有${detail.unassignedIncomeCount}条收入未分配到项目。`);
  if (detail) {
    for (const [name, state] of Object.entries(detail.sources)) {
      if (state.status !== 'ready') warnings.push(`${name}来源不可用，相关金额不能视为零。`);
    }
  }
  return {
    ...base,
    status: 'ready' as const,
    currencyCode: source.currencyCode,
    projectCount: source.projectCount,
    contractCount: source.contractCount,
    contractAmount: source.contractAmount,
    invoicedAmount: source.invoicedAmount,
    receivedAmount: source.receivedAmount,
    outstandingAmount: source.outstandingAmount,
    overdueAmount: source.overdueAmount,
    warnings: warnings.slice(0, 16),
    ...(detail
      ? {
          financial: detail.currencies.map(currency => ({
            currencyCode: currency.currencyCode,
            ...(detail.sources.income?.status === 'ready' ? { income: currency.income } : {}),
            ...(detail.sources.invoice?.status === 'ready' ? { invoice: currency.invoice } : {}),
            ...(detail.sources.receipt?.status === 'ready' ? { receipt: currency.receipt } : {}),
            ...(currency.ledgerNet === null ? {} : { ledgerNet: currency.ledgerNet }),
          })),
          projects: detail.projects.map(project => ({
            name: project.label.slice(0, 200),
            shared: project.shared,
            ownershipUnknown: project.ownershipUnknown,
            currencies: project.currencies.map(currency => ({
              currencyCode: currency.currencyCode,
              knownInvestment: currency.investment,
              hours: currency.hours,
              laborUnpriced: currency.laborUnpriced,
            })),
          })),
          sharedProjectCount: detail.sharedCount,
          unassignedIncomeCount: detail.unassignedIncomeCount,
        }
      : {}),
  };
}
