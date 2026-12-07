import { readErpContact, readLocalContact } from './contact-delete.js';
import { invocationLinks, writeKey } from './idempotency.js';
import { kv } from '@77-zhike/app-sdk/server';
import { getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';
import { listLinkSets, lookupLink, zhike } from './zhike-api.js';
import { resolvePersonnel } from './personnel.js';
import { syncContactMobile } from './contact-links.js';
const NAME = 'name';
const OWNER = 'owner_id';
const PHONE = 'phone';
async function optionalLink(setId: string, externalId: string) {
  try { const link = await lookupLink(setId, {externalId});
    if (link.setId !== setId || link.externalId !== externalId || !link.localId) throw new Error('reverse_link_mismatch');
    return link;
  } catch (error) {
    const failure = error as {status?: number; code?: string};
    if (failure.status === 404 && failure.code === 'not_found') return null;
    throw error;
  }
}
/**
 * 企企客户的负责人 → 智客成员，依赖**人员映射**里已有这个企企用户的链接。
 *
 * 该企企用户没被映射时，`lookupLink` 返回 404 `not_found`；原样冒泡出来就是个无差别的
 * `not_found`（这正是"在企企建了客户却没同步进智客"的真实原因，见 2026-09-16 记录），
 * 既看不出是哪一步失败，也不知道该补哪条映射。这里换成能指明动作的错误码，
 * 并把**缺映射的那个企企用户**记进日志，便于直接去人员映射页补上。
 */
async function resolveErpOwner(ownerUserId: string, tenant: string, externalId: string) {
  try {
    return await resolvePersonnel(ownerUserId, tenant, {listLinkSets,lookupLink}, 'external');
  } catch (error) {
    const failure = error as {status?: number; code?: string};
    if (failure.status === 404 && failure.code === 'not_found') {
      console.error('qiqi_reverse_customer_owner_unmapped', {tenant, externalId, ownerUserId});
      throw new Error('reverse_customer_owner_unmapped');
    }
    throw error;
  }
}
async function readErp(objectType: string, id: string, fields: string[]) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('erp_identity_invalid');
  const { list: rows } = await queryErpList<Record<string, unknown>>(getWorkspaceErp(), {
    objectType,
    criteriaStr: 'id = :id',
    variables: { id },
    fields,
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== id) throw new Error('erp_object_unavailable');
  return rows[0];
}
export async function reverseCustomer(externalId: string, tenant: string, invocationId: string) {
  const { createLinkSet, createLink } = invocationLinks(invocationId);
  const customer = await readErp('Customer', externalId, ['id','name','ownerUserId','externalSystemCode','externalObjectType','externalObjectId']);
  if (customer.externalSystemCode === ERP_EXTERNAL_SYSTEM_CODE
    && customer.externalObjectType === ERP_EXTERNAL_OBJECT_TYPE.account) return {ignored:'outbound_customer'};
  const set = await createLinkSet({key:'qiqi-customers',name:'企企客户映射',localType:{kind:'record',objectSlug:'accounts'},
    externalSystemKey:'qiqi-erp',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:tenant,externalType:'Customer'});
  const linked = await optionalLink(set.id, externalId);
  if (linked) { await zhike('/objects/accounts/records/' + encodeURIComponent(linked.localId)); return {localId:linked.localId}; }
  if (typeof customer.name !== 'string' || !customer.name.trim() || typeof customer.ownerUserId !== 'string' || !customer.ownerUserId) throw new Error('erp_customer_required_fields_missing');
  const owner = await resolvePersonnel(customer.ownerUserId, tenant, {listLinkSets,lookupLink}, 'external');
  const key = `reverse-customer:${tenant}:${externalId}`;
  let pending = JSON.parse(await kv.get(key) ?? 'null');
  if (pending?.status === 'creating' && (pending.invocationId !== invocationId || !pending.body
    || typeof pending.startedAt !== 'number' || Date.now() - pending.startedAt >= 6 * 86400000)) {
    // 历史标记、其他入站调用或接近平台七天保留期时，禁止盲目重建。
    throw new Error('reverse_customer_create_outcome_unknown');
  }
  if (!pending || pending.status === 'creating') {
    if (!pending) {
      pending = {status:'creating', invocationId, startedAt: Date.now(),
        body: JSON.stringify({values:{[NAME]:customer.name.trim(),[OWNER]:owner.localId}})};
      await kv.set(key, JSON.stringify(pending));
    }
    const created = await zhike('/objects/accounts/records', {method:'POST',headers:{'Idempotency-Key':await writeKey(invocationId,'customer-create',tenant,externalId)},body:pending.body});
    if (typeof created.recordId !== 'string') throw new Error('reverse_customer_create_invalid');
    pending = {status:'created',localId:created.recordId};
    await kv.set(key, JSON.stringify(pending));
  }
  if (pending.status !== 'created' || typeof pending.localId !== 'string') throw new Error('reverse_customer_recovery_invalid');
  const readback = await zhike('/objects/accounts/records/' + encodeURIComponent(pending.localId));
  if (readback.recordId !== pending.localId || readback.values[OWNER] !== owner.localId || readback.values[NAME] !== customer.name.trim()) throw new Error('reverse_customer_readback_mismatch');
  const link = await createLink(set.id,{localId:pending.localId,externalId});
  if (link.localId !== pending.localId || link.externalId !== externalId || link.setId !== set.id) throw new Error('reverse_customer_link_mismatch');
  await kv.delete(key);
  console.warn('qiqi_reverse_customer_readback',{externalId,localId:link.localId,linkId:link.id});
  return {localId:link.localId};
}
export async function reverseMobile(externalId: string, tenant: string, invocationId: string) {
  const { createLinkSet, createLink } = invocationLinks(invocationId);
  const set = await createLinkSet({key:'qiqi-contacts',name:'企企联系人映射',localType:{kind:'record',objectSlug:'contacts'},
    externalSystemKey:'qiqi-erp',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:tenant,externalType:'PublicContact'});
  const link = await optionalLink(set.id, externalId);
  if (!link) return {ignored:'unmapped_contact'};
  const contact = await readErpContact(externalId);
  if (!contact || !await readLocalContact(link.localId)) return {ignored:'contact_not_found'};
  const mobile = contact.mobile ?? '';
  if (typeof mobile !== 'string') throw new Error('erp_mobile_invalid');
  const path = '/objects/contacts/records/' + encodeURIComponent(link.localId);
  const result = await syncContactMobile(mobile, {
    readTarget: async () => {
      const record = await zhike(path);
      if (record.recordId !== link.localId) throw new Error('reverse_contact_mismatch');
      const value = record.values[PHONE] ?? '';
      if (typeof value !== 'string') throw new Error('local_mobile_invalid');
      return value;
    },
    writeTarget: async value => { await zhike(path,{method:'PATCH',headers:{'Idempotency-Key':await writeKey(invocationId,'contact-mobile',tenant,externalId)},body:JSON.stringify({values:{[PHONE]:value}})}); },
  });
  console.warn('qiqi_reverse_mobile_readback',{externalId,localId:link.localId,changed:result.changed});
  return result;
}
