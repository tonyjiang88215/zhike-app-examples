import { lookupLink } from './zhike-api.js';
import { connectionContext } from './erp-context.js';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { invocationLinks, writeKey } from './idempotency.js';
import { zhike } from './zhike-api.js';

const NAME = 'name';

function identity(value: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Error('customer_identity_invalid');
  return value;
}

async function optionalLink(setId: string, query: {localId: string} | {externalId: string}) {
  try {
    const link = await lookupLink(setId, query);
    if (link.setId !== setId || !link.localId || !link.externalId
      || ('localId' in query && link.localId !== query.localId)
      || ('externalId' in query && link.externalId !== query.externalId)) throw new Error('customer_name_link_mismatch');
    return link;
  } catch (error) {
    const failure = error as {status?: number; code?: string};
    if (failure.status === 404 && failure.code === 'not_found') return null;
    throw error;
  }
}

async function customerSet(invocationId: string, externalTenantId: string) {
  return invocationLinks(invocationId).createLinkSet({key:'qiqi-customers',name:'企企客户映射',
    localType:{kind:'record',objectSlug:'accounts'},externalSystemKey:'qiqi-erp',
    environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId,externalType:'Customer'});
}

async function readLocalName(localId: string) {
  const record = await zhike('/objects/accounts/records/' + encodeURIComponent(identity(localId)));
  if (record.recordId !== localId) throw new Error('local_customer_mismatch');
  const name = record.values?.[NAME];
  if (typeof name !== 'string' || !name.trim()) throw new Error('local_customer_name_missing');
  return name.trim();
}

async function readErpName(externalId: string) {
  const id = identity(externalId);
  const { list: rows } = await queryErpList<{ id?: unknown; name?: unknown }>(getWorkspaceErp(), {
    objectType: 'Customer',
    criteriaStr: 'id = :id',
    variables: { id },
    fields: ['id', 'name'],
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== id) throw new Error('erp_customer_unavailable');
  if (typeof rows[0].name !== 'string' || !rows[0].name.trim()) throw new Error('erp_customer_name_missing');
  return rows[0].name.trim();
}

export async function syncCustomerName(localId: string, invocationId: string) {
  const context = await connectionContext();
  const set = await customerSet(invocationId, context.externalTenantId);
  const link = await optionalLink(set.id, {localId});
  if (!link) return {ignored:'unmapped_customer'};
  const localName = await readLocalName(localId);
  if (await readErpName(link.externalId) === localName) return {changed:false};
  await getWorkspaceErp().patchObject('Customer', identity(link.externalId), {
    data: { name: localName },
    ignoreWarning: true,
  });
  if (await readErpName(link.externalId) !== localName) throw new Error('erp_customer_name_readback_mismatch');
  console.warn('qiqi_customer_name_result',{direction:'local',localId,externalId:link.externalId,changed:true});
  return {changed:true};
}

export async function reverseCustomerName(externalId: string, tenant: string, invocationId: string) {
  const set = await customerSet(invocationId, tenant);
  const link = await optionalLink(set.id, {externalId});
  if (!link) return {ignored:'unmapped_customer'};
  const erpName = await readErpName(externalId);
  if (await readLocalName(link.localId) === erpName) return {changed:false};
  const path = '/objects/accounts/records/' + encodeURIComponent(identity(link.localId));
  await zhike(path,{method:'PATCH',headers:{'Idempotency-Key':await writeKey(invocationId,'customer-name',tenant,externalId)},
    body:JSON.stringify({values:{[NAME]:erpName}})});
  if (await readLocalName(link.localId) !== erpName) throw new Error('local_customer_name_readback_mismatch');
  console.warn('qiqi_customer_name_result',{direction:'external',localId:link.localId,externalId,changed:true});
  return {changed:true};
}
