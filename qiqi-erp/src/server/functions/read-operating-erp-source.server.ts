import { getSetting, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { ERP_SOURCE_KEY, parseErpSource } from '../customer-operations/erp-source.js';
export default async function () {
  await requireWorkspaceAdmin();
  const setting = await getSetting(ERP_SOURCE_KEY), config = parseErpSource(setting.value);
  return { revision: setting.revision, customerCount: config ? Object.keys(config.customerCodes).length : 0, sourceId: config?.sourceId ?? null };
}
