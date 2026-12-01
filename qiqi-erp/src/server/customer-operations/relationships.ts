import { allPages } from '../mappings/pages.js';
import { getRecord, getMember, queryRecords } from '../zhike-open-api.js';
import { sourceFailure, type SourceStatus } from './truth.js';

export type OperatingRelationships = {
  contacts: { id: string; name: string; title: string | null }[];
  /** 仅来自 Account.owner_id，不将客户负责人冒充客户成功/交付负责人。 */
  owner: { id: string; name: string } | null;
  contactStatus: SourceStatus; ownerStatus: SourceStatus;
};

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
export async function readOperatingRelationships(recordId: string): Promise<OperatingRelationships> {
  if (!validId(recordId)) throw new Error('operating_relationship_scope_invalid');
  const account = await getRecord('accounts', recordId);
  if (account.objectSlug !== 'accounts' || account.recordId !== recordId) throw new Error('operating_relationship_customer_mismatch');
  const result: OperatingRelationships = { contacts: [], owner: null, contactStatus: 'unavailable', ownerStatus: 'unavailable' };
  await Promise.all([
    (async () => {
      try {
        // 现有公开 Query 未保证多客户关系过滤；只在关系空间读取，完整校验后投影当前客户。
        const contacts = await allPages(cursor => queryRecords('contacts', { limit: 100, ...(cursor ? { cursor } : {}) }));
        const ids = new Set<string>();
        for (const contact of contacts) {
          if (contact.objectSlug !== 'contacts' || !validId(contact.recordId) || ids.has(contact.recordId)
            || !Array.isArray(contact.values.account_ids) || contact.values.account_ids.some(id => !validId(id))) throw new Error('operating_contact_relation_unavailable');
          ids.add(contact.recordId);
          if (!contact.values.account_ids.includes(recordId)) continue;
          if (!contact.displayLabel) throw new Error('operating_contact_invalid');
          result.contacts.push({ id: contact.recordId, name: contact.displayLabel,
            title: typeof contact.values.title === 'string' && contact.values.title.trim() ? contact.values.title : null });
        }
        result.contactStatus = 'ready';
      } catch (error) { result.contacts = []; result.contactStatus = sourceFailure(error); }
    })(),
    (async () => {
      try {
        const ownerId = account.values.owner_id;
        if (ownerId == null || ownerId === '') { result.ownerStatus = 'ready'; return; }
        if (!validId(ownerId)) throw new Error('operating_owner_invalid');
        const owner = await getMember(ownerId);
        if (owner.id !== ownerId || !owner.displayName || owner.status !== 'active') throw new Error('operating_owner_invalid');
        result.owner = { id: owner.id, name: owner.displayName }; result.ownerStatus = 'ready';
      } catch (error) { result.ownerStatus = sourceFailure(error); }
    })(),
  ]);
  return result;
}
