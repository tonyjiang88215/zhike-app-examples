import { connectionContext } from '../erp-context.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';
import { findCustomerSet, readErpCustomers } from '../customer-mapping.js';
import { allPages } from '../mappings/pages.js';
import { mappingRows } from '../mappings/rows.js';
import { getRecord, listLinks } from '../zhike-open-api.js';

export default async function () {
  const identity = await connectionContext();
  const context = { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: identity.externalTenantId };
  const set = await findCustomerSet(context);
  const links = set ? await allPages(cursor => listLinks(set.id, { limit: 100, ...(cursor ? { cursor } : {}) })) : [];
  const accounts = await Promise.all(links.map(link => getRecord('accounts', link.localId)));
  let external: Map<string, string> | null = new Map();
  if (links.length) {
    try {
      const customers = await readErpCustomers(links.map(link => link.externalId));
      external = new Map([...customers].map(([id, customer]) => [id, customer.name]));
    } catch { external = null; }
  }
  return { context, setId: set?.id ?? null,
    items: mappingRows(accounts.map(row => ({ id: row.recordId, label: row.displayLabel || row.recordId })),
      set?.id ?? null, links, external) };
}
