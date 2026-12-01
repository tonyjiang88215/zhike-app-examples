import { getSetting, setSetting, getCurrentUser, getWorkspaceConnection, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk/ui';
import { getRecord, listRecords } from '../zhike-open-api.js';
import { connectionContext } from '../erp-context.js';
import { getQiqiClientForWorkspace } from '../erp-api.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { readCustomerBusinessDataset } from '../business-view.js';
import { allPages } from '../mappings/pages.js';
import { ERP_SOURCE_KEY, parseErpSource } from './erp-source.js';
import { snapshotHash } from './snapshot-model.js';
import { SNAPSHOT_SETTING, SnapshotStore } from './snapshot-store.js';
import { snapshotSourceAdapter } from './snapshot-source.js';

const connectionKey = () => { const connection = getWorkspaceConnection(); return `${connection.id}:${connection.generation}`; };
export function operatingSnapshotStore() {
  const source = snapshotSourceAdapter();
  return new SnapshotStore({
    memberId: () => getCurrentUser().workspaceMemberId, requireAdmin: requireWorkspaceAdmin,
    setting: () => getSetting(SNAPSHOT_SETTING),
    save: (state, revision) => setSetting(SNAPSHOT_SETTING, state as unknown as JsonValue, { expectedRevision: revision }),
    schema: source.schema, query: source.query, publish: source.publish,
    connectionKey, configRevision: async () => (await getSetting(ERP_SOURCE_KEY)).revision,
    account: async id => { const record = await getRecord('accounts', id); if (record.objectSlug !== 'accounts' || record.recordId !== id) throw new Error('operating_snapshot_account_mismatch'); return record; },
    dataset: async id => {
      const [data, setting] = await Promise.all([readCustomerBusinessDataset(id), getSetting(ERP_SOURCE_KEY)]);
      const customerCode = parseErpSource(setting.value)?.customerCodes[id];
      if (!customerCode) throw new Error('operating_snapshot_customer_scope_unavailable');
      return { ...data, customerCode };
    }, now: () => Date.now(), uuid: () => crypto.randomUUID(),
    scope: async () => {
      const [setting, accounts, identity] = await Promise.all([getSetting(ERP_SOURCE_KEY),
        allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) })),
        connectionContext(getWorkspaceConnection().value, getQiqiClientForWorkspace({ reuseIdentity: true }))]);
      const config = parseErpSource(setting.value); if (!config) throw new Error('operating_snapshot_customer_scope_required');
      const allowed = new Set(accounts.map(account => account.recordId));
      const accountIds = Object.keys(config.customerCodes);
      if (accountIds.some(id => !allowed.has(id))) throw new Error('operating_snapshot_customer_scope_unavailable');
      return { accountIds, configRevision: setting.revision, connectionKey: connectionKey(), originKey: (await snapshotHash([ERP_ENVIRONMENT_KEY, identity.externalTenantId])).slice(0, 32) };
    },
  });
}
