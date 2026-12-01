import type { createLinkSet, createLink, lookupLink } from './zhike-api.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';

type ContactPorts = {
  createLinkSet: typeof createLinkSet;
  createLink: typeof createLink;
  lookupLink: typeof lookupLink;
  /** 无 ID 时按智客外部引用恢复已创建主档；有 ID 时只读取该主档。 */
  findPublicContact: (externalId?: string) => Promise<{ id: string } | null>;
  createPublicContact: () => Promise<{ id: string }>;
  /** 返回目标客户与主档之间的精确关系，禁止仅按客户取第一条。 */
  findRelations: (publicContactId: string, customerId: string) => Promise<Array<{
    id: string; publicContactId: string; objectType: string; objectId: string;
  }>>;
  addRelation: (publicContactId: string, customerId: string) => Promise<void>;
};

/** 主档独立同步；客户映射延迟到主档与 Link 持久化后解析。 */
export async function syncContactLink(localId: string, externalTenantId: string,
  resolveCustomerIds: () => Promise<string[]>, ports: ContactPorts) {
  if (!localId || !externalTenantId) {
    throw new Error('contact_identity_missing');
  }
  const set = await ports.createLinkSet({ key: 'qiqi-contacts', name: '企企联系人映射',
    localType: { kind: 'record', objectSlug: 'contacts' }, externalSystemKey: 'qiqi-erp',
    environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId, externalType: 'PublicContact' });
  let previous;
  try {
    previous = await ports.lookupLink(set.id, { localId });
  } catch (error) {
    const failure = error as { status?: number; code?: string };
    if (failure?.status !== 404 || failure.code !== 'not_found') throw error;
  }
  if (previous && (previous.setId !== set.id || previous.localId !== localId || !previous.externalId)) {
    throw new Error('contact_link_mismatch');
  }
  let contact = await ports.findPublicContact(previous?.externalId);
  if (previous && (!contact || contact.id !== previous.externalId)) throw new Error('linked_contact_unavailable');
  if (!contact) {
    const created = await ports.createPublicContact();
    contact = await ports.findPublicContact();
    if (!contact || !contact.id || contact.id !== created.id) throw new Error('contact_created_readback_failed');
  }
  // 先保存主档身份，再修复关联。关联失败重试时能确定复用同一个主档。
  const link = await ports.createLink(set.id, { localId, externalId: contact.id });
  if (link.setId !== set.id || link.localId !== localId || link.externalId !== contact.id) {
    throw new Error('contact_link_readback_mismatch');
  }
  const customerIds = await resolveCustomerIds();
  if (customerIds.some(id => !id)) throw new Error('contact_customer_invalid');
  const relationIds: string[] = [];
  for (const customerId of new Set(customerIds)) {
    const validate = (rows: Awaited<ReturnType<ContactPorts['findRelations']>>) => {
      if (rows.length > 1 || rows.some(row => !row.id || row.objectType !== 'Customer'
        || row.objectId !== customerId || row.publicContactId !== contact.id)) {
        throw new Error('contact_relation_mismatch');
      }
      return rows[0];
    };
    let relation = validate(await ports.findRelations(contact.id, customerId));
    if (!relation) {
      await ports.addRelation(contact.id, customerId);
      relation = validate(await ports.findRelations(contact.id, customerId));
      if (!relation) throw new Error('contact_relation_readback_failed');
    }
    relationIds.push(relation.id);
  }
  return { erpId: contact.id, contactLink: { setId: set.id, linkId: link.id, revision: link.revision }, relationIds };
}

/** 两个方向都按当前主档值比较；事件通知仅用于触发重新读取。 */
export async function syncContactMobile(source: string, ports: {
  readTarget: () => Promise<string>;
  writeTarget: (mobile: string) => Promise<void>;
}) {
  if (typeof source !== 'string') throw new Error('contact_mobile_invalid');
  if (await ports.readTarget() === source) return { changed: false };
  await ports.writeTarget(source);
  if (await ports.readTarget() !== source) throw new Error('contact_mobile_readback_failed');
  return { changed: true };
}
