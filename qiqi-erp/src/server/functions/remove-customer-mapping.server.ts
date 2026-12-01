import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { connectionContext } from '../erp-context.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { requireCustomerSet } from '../customer-mapping.js';
import { deleteLink, getLink } from '../zhike-open-api.js';

export default async function (input: { setId: string; linkId: string; expectedRevision: number }) {
  await requireWorkspaceAdmin();
  const identity = await connectionContext();
  const set = await requireCustomerSet(input.setId,
    { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: identity.externalTenantId });
  const link = await getLink(set.id, input.linkId);
  if (link.revision !== input.expectedRevision) throw new Error('mapping_identity_mismatch');
  await deleteLink(set.id, link.id, { expectedRevision: input.expectedRevision });
  return { ok: true };
}
