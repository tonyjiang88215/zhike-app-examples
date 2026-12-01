import readCustomerBusiness from './functions/read-customer-business.server.js';
import { getRecord, queryRecords } from './zhike-open-api.js';
import { projectCustomerBusiness, resolveCustomerBusinessSubject, type CustomerBusinessInput } from './customer-business-action.js';
import { actionCustomerScope, actionFacts } from './project-actions.js';

/** 独立 Action 与页面共用经营/财务 Reader、Link 和当前企企人员身份链。 */
export async function readCustomerBusinessAction(input: CustomerBusinessInput) {
  const located = await resolveCustomerBusinessSubject(input, {
    get: recordId => getRecord('accounts', recordId),
    query: name => queryRecords('accounts', { filter: { $and: [{ field: 'name', operator: 'contains', value: name }] },
      sorts: [{ field: 'name', direction: 'asc' }], limit: 5 }),
  });
  if (located.status !== 'ready') return { status: located.status, candidates: located.candidates };
  let scope;
  try { scope = (await actionCustomerScope({ object: 'accounts', recordId: located.record.recordId }))!; }
  catch (error) {
    if (error instanceof Error && error.message === 'customer_cache_not_visible') return { status: 'not-visible' as const };
    throw error;
  }
  const level = input.level ?? 'summary';
  const source = await readCustomerBusiness({ object: 'accounts', recordId: located.record.recordId,
    forceRefresh: input.forceRefresh ?? false, includeFinancial: level === 'financial' });
  if (source.recordId !== located.record.recordId) throw new Error('customer_action_record_mismatch');
  const result = actionFacts(projectCustomerBusiness(source, level));
  await scope.verify();
  return result;
}
