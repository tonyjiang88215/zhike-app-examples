import type { createLinkSet, createLink, lookupLink } from './zhike-api.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';

type Ports = {
  createLinkSet: typeof createLinkSet;
  createLink: typeof createLink;
  lookupLink: typeof lookupLink;
  /** 无 ID 时按智客外部引用查询；有 ID 时按既有 Link 查询。 */
  findCustomer: (externalId?: string) => Promise<{ id: string } | null>;
  createCustomer: () => Promise<{ id: string }>;
};

export async function syncCustomerLink(localId: string, externalTenantId: string, ports: Ports) {
  // 在 ERP 写入前确认业务集合可维护，不能借用基础 App 的只读集合。
  const set = await ports.createLinkSet({ key: 'qiqi-customers', name: '企企客户映射',
    localType: { kind: 'record', objectSlug: 'accounts' }, externalSystemKey: 'qiqi-erp',
    environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId, externalType: 'Customer' });
  let previous;
  try {
    previous = await ports.lookupLink(set.id, { localId });
  } catch (error) {
    const failure = error as { status?: number; code?: string };
    if (failure?.status !== 404 || failure.code !== 'not_found') throw error;
  }
  if (previous && (previous.setId !== set.id || previous.localId !== localId || !previous.externalId)) {
    throw new Error('customer_link_mismatch');
  }
  let customer = await ports.findCustomer(previous?.externalId);
  if (previous && (!customer || customer.id !== previous.externalId)) throw new Error('linked_customer_unavailable');
  if (!customer) {
    const created = await ports.createCustomer();
    customer = await ports.findCustomer();
    if (!customer || customer.id !== created.id) throw new Error('qiqi_created_readback_failed');
  }
  const link = await ports.createLink(set.id, { localId, externalId: customer.id });
  if (link.setId !== set.id || link.localId !== localId || link.externalId !== customer.id) {
    throw new Error('customer_link_readback_mismatch');
  }
  return { erpId: customer.id, customerLink: { setId: set.id, linkId: link.id, revision: link.revision } };
}
