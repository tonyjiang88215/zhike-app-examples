import { readLocalContact } from './contact-delete.js';
import { invocationLinks } from './idempotency.js';
import { listLinkSets, lookupLink } from './zhike-api.js';
import { connectionContext } from './erp-context.js';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';
import { resolvePersonnel } from './personnel.js';
import { syncContactLink, syncContactMobile } from './contact-links.js';

// 智客公开字段 Key；与可修改的显示名称分离。
const FIELDS = {
  name: 'name', phone: 'phone',
  email: 'email', owner: 'owner_id',
  accounts: 'account_ids',
};
function identity(id: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('contact_reference_invalid');
  return id;
}
async function findPublicContact(localId: string, externalId?: string) {
  const { list: rows } = await queryErpList<{
    id?: unknown;
    mobile?: unknown;
    externalObjectId?: unknown;
    externalObjectType?: unknown;
    externalSystemCode?: unknown;
  }>(getWorkspaceErp(), {
    objectType: 'PublicContact',
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
    criteriaStr: externalId
      ? 'id = :externalId'
      : 'externalObjectId = :localId and externalObjectType = :externalObjectType and externalSystemCode = :externalSystemCode',
    variables: externalId
      ? { externalId: identity(externalId) }
      : {
          localId: identity(localId),
          externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.contact,
          externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
        },
    fields: ['id', 'mobile', 'externalObjectId', 'externalObjectType', 'externalSystemCode'],
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('public_contact_lookup_invalid');
  const row = rows[0];
  if (!row) return null;
  if (typeof row.id !== 'string' || (externalId ? row.id !== externalId
    : row.externalObjectId !== localId || row.externalObjectType !== ERP_EXTERNAL_OBJECT_TYPE.contact
      || row.externalSystemCode !== ERP_EXTERNAL_SYSTEM_CODE)) {
    throw new Error('public_contact_identity_mismatch');
  }
  return { ...row, id: row.id };
}

export async function syncContact(recordId: string, operation: 'create' | 'mobile' | 'relations', invocationId: string) {
  const { createLinkSet, createLink } = invocationLinks(invocationId);
  identity(recordId);
  console.warn('qiqi_contact_read_started');
  const record = await readLocalContact(recordId);
  if (!record) { console.warn('qiqi_contact_skipped', { recordId, reason: 'source_not_found' }); return { ignored: 'source_not_found' }; }
  const values = record.values;
  const mobile = values[FIELDS.phone] ?? '';
  if (typeof mobile !== 'string') throw new Error('contact_mobile_invalid');
  console.warn('qiqi_contact_read_completed');
  const context = await connectionContext();
  const set = await createLinkSet({ key: 'qiqi-contacts', name: '企企联系人映射',
    localType: { kind: 'record', objectSlug: 'contacts' }, externalSystemKey: 'qiqi-erp',
    environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: context.externalTenantId, externalType: 'PublicContact' });
  if (operation === 'mobile') {
    // 更新通知不隐式创建或换绑联系人。
    const link = await lookupLink(set.id, { localId: recordId });
    if (link.setId !== set.id || link.localId !== recordId) throw new Error('contact_link_mismatch');
    const result = await syncContactMobile(mobile, {
      readTarget: async () => {
        const row = await findPublicContact(recordId, link.externalId);
        if (!row) throw new Error('linked_contact_unavailable');
        if (row.mobile != null && typeof row.mobile !== 'string') throw new Error('erp_mobile_invalid');
        return row.mobile ?? '';
      },
      writeTarget: async value => {
        await getWorkspaceErp().patchObject('PublicContact', identity(link.externalId), {
          data: { mobile: value },
          ignoreWarning: true,
        });
      },
    });
    console.warn('qiqi_contact_mobile_result', { recordId, changed: result.changed });
    return result;
  }
  const name = values[FIELDS.name];
  const owner = values[FIELDS.owner];
  const accountIds = values[FIELDS.accounts] ?? [];
  if (typeof name !== 'string' || !name.trim()) throw new Error('contact_name_missing');
  if (typeof owner !== 'string' || !owner) throw new Error('contact_owner_missing');
  const mapping = await resolvePersonnel(owner, context.externalTenantId, { listLinkSets, lookupLink });
  const emails = values[FIELDS.email];
  const email = Array.isArray(emails) ? emails.find(item => typeof item === 'string' && item.trim()) : emails;
  const data = { name: name.trim(), mobile, ...(typeof email === 'string' && email.trim() ? { email: email.trim() } : {}),
    ownerUserId: mapping.externalId, firstDealTime: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) };
  const result = await syncContactLink(recordId, context.externalTenantId, async () => {
    if (!Array.isArray(accountIds) || accountIds.some(id => typeof id !== 'string' || !id)) {
      throw new Error('contact_customers_invalid');
    }
    if (!accountIds.length) return [];
    const customers = await createLinkSet({ key: 'qiqi-customers', name: '企企客户映射',
      localType: { kind: 'record', objectSlug: 'accounts' }, externalSystemKey: 'qiqi-erp',
      environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: context.externalTenantId, externalType: 'Customer' });
    const customerIds: string[] = [];
    for (const localId of new Set(accountIds as string[])) {
      const link = await lookupLink(customers.id, { localId });
      if (link.setId !== customers.id || link.localId !== localId) throw new Error('customer_link_mismatch');
      customerIds.push(identity(link.externalId));
    }
    return customerIds;
  }, {
    createLinkSet, createLink, lookupLink,
    findPublicContact: externalId => findPublicContact(recordId, externalId),
    createPublicContact: async () => {
      const created = await getWorkspaceErp().createObject('PublicContact', {
        data: {
          ...data,
          externalObjectId: recordId,
          externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.contact,
          externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
        },
        saveAsDraft: false,
        ignoreWarning: true,
      });
      return created as { id: string };
    },
    findRelations: async (publicContactId, customerId) => {
      const { list: rows } = await queryErpList<{
        id: string;
        publicContactId: string;
        objectType: string;
        objectId: string;
      }>(getWorkspaceErp(), {
        objectType: 'Contact',
        firstResult: 0,
        maxResult: 2,
        includeTotal: false,
        criteriaStr: 'objectType = :objectType and objectId = :customerId and publicContactId = :publicContactId',
        variables: {
          objectType: 'Customer',
          customerId: identity(customerId),
          publicContactId: identity(publicContactId),
        },
        fields: ['id', 'objectType', 'objectId', 'publicContactId'],
      });
      if (!Array.isArray(rows)) throw new Error('contact_relations_invalid');
      return rows;
    },
    addRelation: async (publicContactId, customerId) => {
      await getWorkspaceErp().patchObject('Customer', identity(customerId), {
        data: {
          contacts: [{ editFlag: 'add', publicContactId, name: data.name, mobile: data.mobile, email: data.email }],
        },
        ignoreWarning: true,
      });
    },
  });
  console.warn('qiqi_contact_link_readback', { recordId, ...result });
  return result;
}
