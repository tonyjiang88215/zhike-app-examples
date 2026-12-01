import { readCustomerCategoryOptions } from '../erp/customer-sync-options.js';

export default async function (input: { query?: string; code?: string }) {
  return readCustomerCategoryOptions(input);
}
