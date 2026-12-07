import { readCustomerBusinessView } from '../business-view.js';
import readFinancial from './read-customer-financial-detail.server.js';

export default async function readCustomerBusiness(input: {
  object?: string;
  recordId: string;
  forceRefresh?: boolean;
  includeFinancial?: boolean;
}) {
  if (input.object !== undefined && input.object !== 'erp_customer') {
    throw new TypeError('business_view_object_unsupported');
  }
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)) throw new TypeError('record_id_invalid');
  if (input.forceRefresh !== undefined && typeof input.forceRefresh !== 'boolean') throw new TypeError('force_refresh_invalid');
  if (input.includeFinancial !== undefined && typeof input.includeFinancial !== 'boolean') throw new TypeError('financial_option_invalid');
  if (input.includeFinancial) {
    const detail = await readFinancial({ object: 'erp_customer', recordId: input.recordId, forceRefresh: input.forceRefresh });
    if (!detail.businessSnapshot) throw new Error('customer_financial_scope_mismatch');
    return { ...detail.businessSnapshot, financialSnapshot: detail };
  }
  return readCustomerBusinessView(input.recordId);
}
