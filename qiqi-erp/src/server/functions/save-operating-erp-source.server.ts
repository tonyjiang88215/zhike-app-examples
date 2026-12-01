import { getSetting, requireWorkspaceAdmin, setSetting } from '@77-zhike/app-sdk/server';
import { readProjectSnapshots } from '../customer-operations/project-source.js';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { ERP_SOURCE_KEY, parseErpSource, readErpSnapshots } from '../customer-operations/erp-source.js';
export default async function (input: { config: JsonValue; expectedRevision: number }) {
  await requireWorkspaceAdmin();
  if (!input || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error('operating_erp_config_invalid');
  const config = parseErpSource(input.config);
  if (!config) throw new Error('operating_erp_config_invalid');
  const previous = await getSetting(ERP_SOURCE_KEY);
  if (previous.revision !== input.expectedRevision) throw new Error('operating_erp_revision_changed');
  const verified = await readErpSnapshots(config);
  if (verified.mappedCount !== Object.keys(config.customerCodes).length || verified.items.length !== verified.mappedCount) throw new Error('operating_erp_mapping_incomplete');
  if (config.projects) {
    const sample = verified.items.find(item => (item.projectCount ?? 0) > 0) ?? verified.items[0];
    if (!sample?.customerCode) throw new Error('operating_project_mapping_unavailable');
    await readProjectSnapshots(config.projects, sample.accountId, sample.customerCode);
  }
  const saved = await setSetting(ERP_SOURCE_KEY, config, { expectedRevision: input.expectedRevision });
  return { revision: saved.revision, customerCount: verified.items.length, sourceId: config.sourceId };
}
