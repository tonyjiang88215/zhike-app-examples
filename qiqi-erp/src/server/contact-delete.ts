import { lookupLink } from './zhike-api.js';
import { invocationLinks, writeKey } from './idempotency.js';
import { connectionContext } from './erp-context.js';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { zhike } from './zhike-api.js';
import { deleteContactPair } from './contact-delete-flow.js';

export async function readLocalContact(id: string) {
  try { return await zhike('/objects/contacts/records/' + encodeURIComponent(id)); }
  catch (error) {
    const failure = error as {status?: number; code?: string};
    if (failure.status === 404 && failure.code === 'resource_not_found') return null;
    throw error;
  }
}
export async function readErpContact(id: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('contact_identity_invalid');
  const { list: rows } = await queryErpList<{ id?: unknown; mobile?: unknown }>(getWorkspaceErp(), {
    objectType: 'PublicContact',
    criteriaStr: 'id = :id',
    variables: { id },
    fields: ['id', 'mobile'],
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => row.id !== id)) throw new Error('contact_delete_identity_mismatch');
  return rows[0] ?? null;
}
/** 只解除该主档的 Customer 关联，不删除客户或其他业务引用。 */
async function removeErpContactRelations(id: string) {
  const workspaceErp = getWorkspaceErp();
  const read = async () => {
    const { list: rows } = await queryErpList<{ id: string; publicContactId: string; objectType: string; objectId: string }>(
      workspaceErp,
      {
        objectType: 'Contact',
        criteriaStr: 'publicContactId = :id',
        variables: { id },
        fields: ['id', 'publicContactId', 'objectType', 'objectId'],
        firstResult: 0,
        maxResult: 101,
        includeTotal: false,
      },
    );
    if (!Array.isArray(rows) || rows.length > 100 || rows.some(row => row.publicContactId !== id || row.objectType !== 'Customer'
      || typeof row.id !== 'string' || typeof row.objectId !== 'string'
      || !/^[A-Za-z0-9_-]{1,100}$/.test(row.id) || !/^[A-Za-z0-9_-]{1,100}$/.test(row.objectId))) {
      throw new Error('contact_delete_relations_invalid');
    }
    return rows;
  };
  const rows = await read();
  for (const row of rows) {
    await workspaceErp.patchObject('Customer', row.objectId, {
      data: { contacts: [{ id: row.id, editFlag: 'delete' }] },
      ignoreWarning: true,
    });
  }
  if ((await read()).length) throw new Error('contact_delete_relations_readback_failed');
}
export async function syncContactDelete(id: string, direction: 'local' | 'external', invocationId: string, tenant?: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('contact_identity_invalid');
  const externalTenantId = tenant ?? (await connectionContext()).externalTenantId;
  const {createLinkSet} = invocationLinks(invocationId);
  const set = await createLinkSet({key:'qiqi-contacts',name:'企企联系人映射',localType:{kind:'record',objectSlug:'contacts'},
    externalSystemKey:'qiqi-erp',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId,externalType:'PublicContact'});
  let link;
  try { link = await lookupLink(set.id, direction === 'local' ? {localId:id} : {externalId:id}); }
  catch (error) {
    const failure = error as {status?: number; code?: string};
    if (failure.status === 404 && failure.code === 'not_found') return {ignored:'unmapped_contact'};
    throw error;
  }
  if (link.setId !== set.id || !link.localId || !link.externalId
    || (direction === 'local' ? link.localId : link.externalId) !== id) throw new Error('contact_delete_link_mismatch');
  const localExists = async () => Boolean(await readLocalContact(link.localId));
  const externalExists = async () => Boolean(await readErpContact(link.externalId));
  const result = await deleteContactPair({
    sourceExists: direction === 'local' ? localExists : externalExists,
    targetExists: direction === 'local' ? externalExists : localExists,
    deleteTarget: async () => {
      if (direction === 'local') {
        await removeErpContactRelations(link.externalId);
        await getWorkspaceErp().deleteObject('PublicContact', link.externalId);
      }
      else await zhike('/objects/contacts/records/' + encodeURIComponent(link.localId), {
        method:'DELETE',headers:{'Idempotency-Key':await writeKey(invocationId,'contact-delete',externalTenantId,link.localId)},
      });
    },
  });
  console.warn('qiqi_contact_delete_result',{direction,localId:link.localId,externalId:link.externalId,...result});
  return result;
}
