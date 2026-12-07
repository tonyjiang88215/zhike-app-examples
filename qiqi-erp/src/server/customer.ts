import { invocationLinks } from './idempotency.js';
import { createWorkspaceMemberErp, getWorkspaceErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { ZHIKE_API_TOKEN, type QiqiErpClient } from '@77-zhike/app-sdk/server';
import { ZHIKE_OPEN_API_BASE } from './platform-endpoints.js';
import { lookupLink } from './zhike-api.js';
import { syncCustomerLink } from './customer-links.js';
import { connectionContext } from './erp-context.js';
import { ERP_EXTERNAL_OBJECT_TYPE, ERP_EXTERNAL_SYSTEM_CODE } from './erp/external-identity.js';
import { requireCustomerSyncConfig } from './erp/customer-sync-config.js';

const NAME_FIELD = 'name';
const OWNER_FIELD = 'owner_id';
type Customer = { id: string; name: string; ownerUserId?: string; externalObjectId: string; externalSystemCode: string };
type ErpRequest = QiqiErpClient;

function isPersonnelMappingMissing(error: unknown) {
  return error instanceof Error && error.message === 'personnel_mapping_missing';
}

/**
 * 客户类型/分类是**租户级配置**，值写错时 ERP 只回一句"参照的对象没有找到：[001]"，
 * 但不告诉你租户里有什么。创建失败时顺手把租户里**在用的分类编码**读出来记到日志，
 * 省掉一轮"人工去企企后台翻配置"。只读，不改写。
 */
async function reportCustomerCategoryOptions(configured: string, request: ErpRequest) {
  try {
    const page = await queryErpList<Record<string, unknown>>(request, {
      objectType: 'Customer',
      fields: ['id', 'name', 'category', 'customerTypeId'],
      firstResult: 0,
      maxResult: 20,
    });
    const codes = [...new Set(page.list
      .map(row => (row.category as { code?: unknown } | undefined)?.code ?? row.category)
      .filter((value): value is string => typeof value === 'string' && value.length > 0))];
    console.warn('qiqi_customer_category_options', { configured,
      total: Number.isSafeInteger(page.total) ? page.total : null, sampledCodes: codes.join(' | ') });
  } catch (error) {
    console.warn('qiqi_customer_category_options_failed', { reason: error instanceof Error ? error.message : 'unknown' });
  }
}

export async function syncCustomer(recordId: string, invocationId: string) {
  const { createLinkSet, createLink } = invocationLinks(invocationId);
  console.warn('qiqi_customer_stage', { stage: 'read-account' });
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(recordId)) throw new Error('record_id_invalid');
  const response = await fetch(`${ZHIKE_OPEN_API_BASE}/objects/accounts/records/${recordId}`, {
    headers: { Authorization: `Bearer ${ZHIKE_API_TOKEN}` }, redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('account_read_failed');
  const record = await response.json() as { values: Record<string, unknown> };
  const name = record.values[NAME_FIELD];
  const ownerId = record.values[OWNER_FIELD];
  if (typeof name !== 'string' || !name.trim()) throw new Error('account_name_missing');
  if (ownerId == null) throw new Error('account_owner_unassigned');
  if (typeof ownerId !== 'string' || !ownerId) throw new Error('account_owner_reference_invalid');
  console.warn('qiqi_customer_stage', { stage: 'read-erp-identity' });
  let externalTenantId: string;
  let customerErp: ErpRequest;
  let mapping: Awaited<ReturnType<typeof createWorkspaceMemberErp>>['mapping'] | null;
  let authSource: 'delegated' | 'workspace-user' | 'workspace-fallback';
  console.warn('qiqi_customer_stage', { stage: 'read-personnel-link' });
  try {
    const personal = await createWorkspaceMemberErp(ownerId);
    externalTenantId = personal.externalTenantId;
    customerErp = personal.erp as ErpRequest;
    mapping = personal.mapping;
    authSource = personal.authSource;
  } catch (error) {
    if (!isPersonnelMappingMissing(error)) throw error;
    externalTenantId = (await connectionContext()).externalTenantId;
    customerErp = getWorkspaceErp();
    mapping = null;
    authSource = 'workspace-fallback';
    console.warn('qiqi_customer_workspace_fallback', { reason: 'personnel_mapping_missing' });
  }
  const config = await requireCustomerSyncConfig();
  const lookup = async (externalId?: string): Promise<Customer | null> => {
    if (externalId && !/^[A-Za-z0-9_-]{1,100}$/.test(externalId)) throw new Error('erp_customer_id_invalid');
    const { list: rows } = await queryErpList<Customer>(customerErp, {
      objectType: 'Customer',
      firstResult: 0,
      maxResult: 2,
      includeTotal: false,
      criteriaStr: externalId
        ? 'id = :externalId'
        : 'externalObjectId = :recordId and externalObjectType = :externalObjectType and externalSystemCode = :externalSystemCode',
      variables: externalId
        ? { externalId }
        : {
            recordId,
            externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.account,
            externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
          },
      fields: ['id', 'name', 'ownerUserId', 'externalObjectId', 'externalSystemCode'],
    });
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('qiqi_customer_lookup_invalid');
    const customer = rows[0] as Customer | undefined;
    if (customer && (!customer.id || customer.name !== name.trim()
      || (mapping && customer.ownerUserId !== mapping.externalId)
      || (externalId ? customer.id !== externalId : customer.externalObjectId !== recordId
        || customer.externalSystemCode !== ERP_EXTERNAL_SYSTEM_CODE))) throw new Error('qiqi_customer_readback_mismatch');
    return customer ?? null;
  };
  const result = await syncCustomerLink(recordId, externalTenantId, {
    createLinkSet, createLink, lookupLink, findCustomer: lookup,
    createCustomer: async () => {
      try {
        return await customerErp.createObject<{ id: string }>('Customer', {
          data: {
            name: name.trim(), abbrName: name.trim(), customerTypeId: config.customerTypeId,
            'category.code': config.customerCategoryCode,
            firstDealTime: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
            ...(mapping ? { ownerUserId: mapping.externalId } : {}),
            externalObjectId: recordId, externalObjectType: ERP_EXTERNAL_OBJECT_TYPE.account,
            externalSystemCode: ERP_EXTERNAL_SYSTEM_CODE,
          },
          saveAsDraft: false,
          ignoreWarning: true,
        });
      } catch (error) {
        await reportCustomerCategoryOptions(config.customerCategoryCode, customerErp);
        throw error;
      }
    },
  });
  console.warn('qiqi_customer_mapping_readback', { recordId, ...result, personnel: mapping, authSource });
  return { ...result, mapping, authSource };
}
