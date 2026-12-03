import readCustomerBusiness from './functions/read-customer-business.server.js';
import { getCurrentUserErpSession } from './erp-api.js';
import { readErpCustomersById } from './business-view.js';
import { financialRow, financialId } from './customer-financial-data.js';
import { projectCustomerBusiness, resolveCustomerBusinessSubject, type CustomerBusinessInput } from './customer-business-action.js';
import { actionCustomerScope, actionFacts } from './project-actions.js';

function escapeLike(value: string) {
  return value.replace(/['\\%_]/g, ' ').trim();
}

export async function readCustomerBusinessAction(input: CustomerBusinessInput) {
  const session = await getCurrentUserErpSession();
  const erp = session.erp;
  const located = await resolveCustomerBusinessSubject(input, {
    get: async customerId => {
      const map = await readErpCustomersById([customerId], erp);
      return map.get(customerId) ?? null;
    },
    query: async keyword => {
      const safe = escapeLike(keyword);
      if (!safe) return { items: [], hasMore: false };
      const res = await erp('/v2/list', {
        objectType: 'Customer',
        fields: ['id', 'code', 'name'],
        criteriaStr: `(name like '%${safe}%' or code like '%${safe}%')`,
        firstResult: 0,
        maxResult: 6,
        page: true,
      }) as { data?: { list?: unknown; page?: { count?: unknown } } };
      const list = Array.isArray(res.data?.list) ? res.data!.list.map(financialRow) : [];
      const count = typeof res.data?.page?.count === 'number' ? res.data.page.count : list.length;
      const items = list.slice(0, 5).map(row => ({
        id: financialId(row.id),
        code: typeof row.code === 'string' ? row.code.trim() : '',
        name: String(row.name ?? row.code ?? row.id).trim(),
      }));
      return { items, hasMore: count > 5 || list.length > 5 };
    },
  });
  if (located.status !== 'ready') return { status: located.status, candidates: located.candidates };
  let scope;
  try {
    scope = (await actionCustomerScope(located.record.id))!;
  } catch (error) {
    if (error instanceof Error && error.message === 'customer_cache_not_visible') return { status: 'not-visible' as const };
    throw error;
  }
  const level = input.level ?? 'summary';
  const source = await readCustomerBusiness({
    object: 'erp_customer',
    recordId: located.record.id,
    forceRefresh: input.forceRefresh ?? false,
    includeFinancial: level === 'financial',
  });
  if (source.recordId !== located.record.id) throw new Error('customer_action_record_mismatch');
  const result = actionFacts(projectCustomerBusiness(source, level));
  await scope.verify();
  return result;
}
