import { listLinkSets, lookupLink } from '../zhike-api.js';
import { resolvePersonnel } from '../personnel.js';
import { connectionContext } from '../erp-context.js';

export default async function readPersonnelMapping(input: { localId: string }) {
  const context = await connectionContext();
  return { context, mapping: await resolvePersonnel(input.localId, context.externalTenantId, { listLinkSets, lookupLink }) };
}
