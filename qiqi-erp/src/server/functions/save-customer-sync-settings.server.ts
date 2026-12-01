import { saveCustomerSyncSettings, type CustomerSyncConfig } from '../erp/customer-sync-config.js';

export default async function (input: { config: CustomerSyncConfig; expectedRevision: number }) {
  return saveCustomerSyncSettings(input);
}
