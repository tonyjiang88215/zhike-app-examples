import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { erp } from './erp-api.js';
import {
  createLinkSet,
  getLinkSet,
  listLinkSets,
  type LinkSet,
} from './zhike-open-api.js';

export const CUSTOMER_SET_KEY = 'qiqi-customers';
export const CUSTOMER_SET_NAME = '企企客户映射';
export const CUSTOMER_SYSTEM = 'qiqi-erp';
export const CUSTOMER_EXTERNAL_TYPE = 'Customer';
export const CUSTOMER_OBJECT = 'accounts';

export type CustomerTarget = { environmentKey: string; externalTenantId: string };
export type ErpCustomerOption = {
  id: string;
  code: string | null;
  name: string;
  externalObjectId: string | null;
  externalObjectType: string | null;
  externalSystemCode: string | null;
};

const ID = /^[A-Za-z0-9_-]{1,100}$/;

function fail(code: string): never { throw new Error(code); }

function validateId(value: unknown, code = 'mapping_invalid_id'): asserts value is string {
  if (typeof value !== 'string' || !ID.test(value)) fail(code);
}

function customer(value: unknown): ErpCustomerOption {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as { id?: unknown; code?: unknown; name?: unknown; externalObjectId?: unknown;
      externalObjectType?: unknown; externalSystemCode?: unknown } : {};
  validateId(row.id, 'qiqi_customer_id_invalid');
  if (typeof row.name !== 'string' || !row.name.trim()) fail('qiqi_customer_page_invalid');
  if (row.code != null && typeof row.code !== 'string') fail('qiqi_customer_page_invalid');
  for (const candidate of [row.externalObjectId, row.externalObjectType, row.externalSystemCode]) {
    if (candidate != null && typeof candidate !== 'string') fail('qiqi_customer_page_invalid');
  }
  return { id: row.id, name: row.name.trim(), code: typeof row.code === 'string' && row.code.trim() ? row.code.trim() : null,
    externalObjectId: typeof row.externalObjectId === 'string' && row.externalObjectId ? row.externalObjectId : null,
    externalObjectType: typeof row.externalObjectType === 'string' && row.externalObjectType ? row.externalObjectType : null,
    externalSystemCode: typeof row.externalSystemCode === 'string' && row.externalSystemCode ? row.externalSystemCode : null };
}

const CUSTOMER_FIELDS = ['id', 'code', 'name', 'externalObjectId', 'externalObjectType', 'externalSystemCode'];

function checkSet(set: Readonly<LinkSet>, target: CustomerTarget) {
  if (set.key !== CUSTOMER_SET_KEY || set.name !== CUSTOMER_SET_NAME
    || set.localType.kind !== 'record' || set.localType.objectSlug !== CUSTOMER_OBJECT
    || set.externalSystemKey !== CUSTOMER_SYSTEM || set.environmentKey !== target.environmentKey
    || set.externalTenantId !== target.externalTenantId || set.externalType !== CUSTOMER_EXTERNAL_TYPE
    || set.ownerKind !== 'app' || set.status !== 'active') fail('mapping_set_scope_mismatch');
}

export async function findCustomerSet(target: CustomerTarget): Promise<LinkSet | null> {
  if (target.environmentKey !== ERP_ENVIRONMENT_KEY) fail('mapping_set_scope_mismatch');
  const page = await listLinkSets({ owner: 'owned', key: CUSTOMER_SET_KEY, localType: 'record',
    objectSlug: CUSTOMER_OBJECT, externalSystemKey: CUSTOMER_SYSTEM, environmentKey: target.environmentKey,
    externalTenantId: target.externalTenantId, externalType: CUSTOMER_EXTERNAL_TYPE, limit: 2 });
  if (page.nextCursor || page.items.length > 1) fail('customer_link_set_ambiguous');
  const set = page.items[0] ?? null;
  if (set) checkSet(set, target);
  return set;
}

export async function requireCustomerSet(setId: string, target: CustomerTarget): Promise<LinkSet> {
  validateId(setId);
  const set = await getLinkSet(setId);
  checkSet(set, target);
  const owned = await findCustomerSet(target);
  if (owned?.id !== set.id) fail('mapping_set_not_owned');
  return set;
}

export async function ensureCustomerSet(target: CustomerTarget): Promise<LinkSet> {
  const existing = await findCustomerSet(target);
  if (existing) return existing;
  const created = await createLinkSet({ key: CUSTOMER_SET_KEY, name: CUSTOMER_SET_NAME,
    localType: { kind: 'record', objectSlug: CUSTOMER_OBJECT }, externalSystemKey: CUSTOMER_SYSTEM,
    environmentKey: target.environmentKey, externalTenantId: target.externalTenantId,
    externalType: CUSTOMER_EXTERNAL_TYPE });
  checkSet(created, target);
  return created;
}

export async function listErpCustomers(input: { query?: string; offset?: number; limit?: number } = {}) {
  const offset = input.offset ?? 0;
  const limit = input.limit ?? 20;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    fail('mapping_invalid_page');
  }
  if (input.query !== undefined && (typeof input.query !== 'string' || input.query.length > 128
    || /[\\%_\x00-\x1f\x7f]/u.test(input.query))) fail('qiqi_invalid_search_characters');
  const literal = input.query?.trim().replaceAll("'", "''");
  const result = await erp('/v2/list', { objectType: CUSTOMER_EXTERNAL_TYPE, fields: CUSTOMER_FIELDS,
    firstResult: offset, maxResult: limit, page: true,
    ...(literal ? { criteriaStr: `(name like '%${literal}%' or code like '%${literal}%')` } : {}) }) as
    { data?: { list?: unknown; page?: { count?: unknown } } };
  const rows = result.data?.list;
  const count = result.data?.page?.count;
  if (!Array.isArray(rows) || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0
    || rows.length > limit || (rows.length === 0 && offset < count) || offset + rows.length > count) {
    fail('qiqi_customer_page_invalid');
  }
  const items = rows.map(customer);
  return { items, total: count, nextOffset: items.length && offset + items.length < count ? offset + items.length : null };
}

export async function readErpCustomers(ids: readonly string[]) {
  const unique = [...new Set(ids)];
  unique.forEach(value => validateId(value, 'qiqi_customer_id_invalid'));
  const found = new Map<string, ErpCustomerOption>();
  for (let start = 0; start < unique.length; start += 100) {
    const chunk = unique.slice(start, start + 100);
    const result = await erp('/v2/list', { objectType: CUSTOMER_EXTERNAL_TYPE, fields: CUSTOMER_FIELDS,
      criteriaStr: chunk.map(value => `id = '${value}'`).join(' or '), firstResult: 0,
      maxResult: chunk.length, page: true }) as { data?: { list?: unknown } };
    if (!Array.isArray(result.data?.list) || result.data.list.length > chunk.length) fail('qiqi_customer_page_invalid');
    for (const value of result.data.list) {
      const item = customer(value);
      if (!chunk.includes(item.id) || found.has(item.id)) fail('qiqi_customer_page_invalid');
      found.set(item.id, item);
    }
  }
  return found;
}

export async function readErpCustomer(id: string): Promise<ErpCustomerOption | null> {
  validateId(id, 'qiqi_customer_id_invalid');
  return (await readErpCustomers([id])).get(id) ?? null;
}

export async function readErpCustomerBusinessCounts(ids: readonly string[]) {
  const unique = [...new Set(ids)];
  unique.forEach(value => validateId(value, 'qiqi_customer_id_invalid'));
  const counts = new Map(unique.map(id => [id, { projects: 0, contracts: 0 }]));
  let firstResult = 0;
  while (unique.length) {
    const result = await erp('/v2/list', { objectType: 'Project', fields: ['id', 'customerId',
      { fieldName: 'contractViews', fields: ['id'] }],
      criteriaStr: unique.map(value => `customerId = '${value}'`).join(' or '),
      firstResult, maxResult: 100, page: true }) as
      { data?: { list?: unknown; page?: { count?: unknown } } };
    const rows = result.data?.list;
    const total = result.data?.page?.count;
    if (!Array.isArray(rows) || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0
      || rows.length > 100 || firstResult + rows.length > total || total > 500) fail('qiqi_business_project_page_invalid');
    for (const value of rows) {
      const row = value && typeof value === 'object' && !Array.isArray(value)
        ? value as { id?: unknown; customerId?: unknown; contractViews?: unknown } : {};
      validateId(row.id, 'qiqi_business_project_page_invalid');
      validateId(row.customerId, 'qiqi_business_project_page_invalid');
      const current = counts.get(row.customerId);
      if (!current || !Array.isArray(row.contractViews)) fail('qiqi_business_project_page_invalid');
      current.projects += 1;
      current.contracts += row.contractViews.length;
    }
    firstResult += rows.length;
    if (!rows.length || firstResult >= total) break;
  }
  return counts;
}
