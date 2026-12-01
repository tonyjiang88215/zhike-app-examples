import { getSetting, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { INDEX_KEY, parseIndex } from '../customer-operations/model.js';
export default async function () {
  await requireWorkspaceAdmin();
  const setting = await getSetting(INDEX_KEY);
  const index = parseIndex(setting.value);
  return { revision: setting.revision, customerCount: index ? Object.keys(index.customers).length : 0 };
}
