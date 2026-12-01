import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { connectionContext } from '../erp-context.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { ensureCustomerSet, readErpCustomer, requireCustomerSet, type CustomerTarget } from '../customer-mapping.js';
import { createLink, getLink, getRecord, updateLink } from '../zhike-open-api.js';

type Stored = { setId: string; linkId: string; expectedRevision: number };

export default async function (input: { target: CustomerTarget; localId: string; externalId: string; stored?: Stored }) {
  await requireWorkspaceAdmin();
  const identity = await connectionContext();
  const target = { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: identity.externalTenantId };
  if (input.target.environmentKey !== target.environmentKey || input.target.externalTenantId !== target.externalTenantId) {
    throw new Error('mapping_connection_changed');
  }
  const [local, external] = await Promise.all([
    getRecord('accounts', input.localId),
    readErpCustomer(input.externalId),
  ]);
  if (local.recordId !== input.localId) throw new Error('mapping_identity_mismatch');
  if (!external || external.id !== input.externalId) throw new Error('mapping_customer_not_found');
  if (input.stored) {
    const set = await requireCustomerSet(input.stored.setId, target);
    const stored = await getLink(set.id, input.stored.linkId);
    if (stored.localId !== input.localId || stored.revision !== input.stored.expectedRevision) {
      throw new Error('mapping_identity_mismatch');
    }
    return updateLink(set.id, stored.id, { localId: input.localId, externalId: input.externalId },
      { expectedRevision: input.stored.expectedRevision });
  }
  const set = await ensureCustomerSet(target);
  return createLink(set.id, { localId: input.localId, externalId: input.externalId });
}
