import { readCustomerSyncSettings } from '../erp/customer-sync-config.js';

export default async function () {
  return readCustomerSyncSettings();
}
