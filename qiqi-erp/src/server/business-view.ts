import { connectionContext } from './erp-context.js';
import { createCurrentUserErp, getQiqiClientForWorkspace, resolveCurrentUserPersonnel } from './erp-api.js';
import { getWorkspaceConnection } from '@77-zhike/app-sdk/server';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import {
  getRecord,
  listLinkSets,
  lookupLink,
  OpenApiDataError,
  type LinkSet,
} from './zhike-open-api.js';
import {
  createCustomerBusinessView,
  parseReceivableContractScopeRows,
  parseProjectBusinessRows,
  parseUnlinkedContractBusinessRows,
  type CustomerBusinessView,
  type ProjectBusinessSnapshot,
} from './business-data.js';

const CUSTOMER_SET_KEY = 'qiqi-customers';
const PAGE_SIZE = 100;
const MAX_PROJECTS = 500;
const MAX_CONTRACTS = 5_000;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

type ErpCustomer = { id: string; name: string };
type CurrentUserErp = Awaited<ReturnType<typeof createCurrentUserErp>>;

const PROJECT_FIELDS = [
  'id',
  'billTypeId',
  'code',
  'name',
  'customerId',
  'financialOrgId',
  {
    fieldName: 'contractViews',
    fields: [
      'id', 'parentId', 'code', 'name', 'customerId', 'projectId', 'endDate',
      'originAmount', 'originReceiptAmount', 'originInvoiceAmount',
      { fieldName: 'currency', fields: ['id', 'code', 'name'] },
    ],
  },
  {
    fieldName: 'contractSettlementItems',
    fields: [
      'id', 'contractId', 'projectId', 'settlementDate', 'originAmount', 'originReceiptAmount', 'receiptStatusId',
    ],
  },
] as const;

const RECEIVABLE_CONTRACT_FIELDS = [
  'id', 'billTypeId', 'customerId', 'projectOrgId', 'billStatus', 'code', 'name', 'projectId', 'endDate',
  'originAmount', 'originReceiptAmount', 'originInvoiceAmount',
  { fieldName: 'project', fields: ['id', 'code', 'name', 'billTypeId'] },
  { fieldName: 'currency', fields: ['id', 'code', 'name'] },
  {
    fieldName: 'arContractSettlementItems',
    fields: ['id', 'settlementDate', 'originAmount', 'originReceiptAmount'],
  },
] as const;

function fail(code: string): never {
  throw new Error(code);
}

function validateId(value: string, code: string) {
  if (!ID.test(value)) throw new TypeError(code);
}

async function currentCustomerSet(client: ReturnType<typeof getQiqiClientForWorkspace>): Promise<LinkSet | null> {
  const context = await connectionContext(getWorkspaceConnection().value, client);
  const page = await listLinkSets({
    owner: 'owned',
    key: CUSTOMER_SET_KEY,
    localType: 'record',
    objectSlug: 'accounts',
    externalSystemKey: 'qiqi-erp',
    environmentKey: ERP_ENVIRONMENT_KEY,
    externalTenantId: context.externalTenantId,
    externalType: 'Customer',
    limit: 2,
  });
  if (page.nextCursor || page.items.length > 1) fail('customer_link_set_ambiguous');
  return page.items[0] ?? null;
}

async function readErpCustomers(externalIds: readonly string[], erp: CurrentUserErp) {
  const ids = [...new Set(externalIds)];
  if (!ids.length) return new Map<string, ErpCustomer>();
  ids.forEach(id => validateId(id, 'erp_customer_id_invalid'));
  const result = await erp('/v2/list', {
    objectType: 'Customer',
    fields: ['id', 'name'],
    criteriaStr: ids.map(id => `id = '${id}'`).join(' or '),
    firstResult: 0,
    maxResult: Math.min(ids.length + 1, 100),
    page: true,
  }) as { data?: { list?: unknown } };
  const rows = result.data?.list;
  if (!Array.isArray(rows) || rows.length > ids.length) fail('qiqi_customer_page_invalid');
  const customers = new Map<string, ErpCustomer>();
  for (const value of rows) {
    const row = value && typeof value === 'object' ? value as { id?: unknown; name?: unknown } : {};
    if (typeof row.id !== 'string' || !ids.includes(row.id) || typeof row.name !== 'string' || !row.name.trim()
      || customers.has(row.id)) fail('qiqi_customer_page_invalid');
    customers.set(row.id, { id: row.id, name: row.name.trim() });
  }
  return customers;
}

type BusinessRows = { projects: unknown[]; contracts: unknown[] };
async function readProjectBusiness(customerIds: readonly string[], erp: CurrentUserErp, capture?: BusinessRows): Promise<ProjectBusinessSnapshot[]> {
  const ids = [...new Set(customerIds)];
  if (!ids.length) return [];
  ids.forEach(id => validateId(id, 'erp_customer_id_invalid'));
  const criteriaStr = ids.map(id => `customerId = '${id}'`).join(' or ');
  const [rows, contractRows] = await Promise.all([(async () => {
    const values: unknown[] = [];
    let firstResult = 0;
    let knownTotal: number | null = null;
    while (true) {
      const result = await erp('/v2/list', {
        objectType: 'Project', fields: PROJECT_FIELDS, criteriaStr,
        firstResult, maxResult: PAGE_SIZE, page: true,
      }) as { data?: { page?: { count?: unknown }; list?: unknown } };
      const pageRows = result.data?.list;
      const total = result.data?.page?.count;
      if (!Array.isArray(pageRows) || pageRows.length > PAGE_SIZE
        || (total !== undefined && (!Number.isSafeInteger(total) || Number(total) < 0))) {
        fail('qiqi_business_project_page_invalid');
      }
      if (typeof total === 'number') {
        if (knownTotal !== null && total !== knownTotal) fail('qiqi_business_project_page_invalid');
        knownTotal = total;
        if (total > MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
      }
      if (knownTotal !== null && (firstResult + pageRows.length > knownTotal
        || (!pageRows.length && firstResult < knownTotal))) fail('qiqi_business_project_page_invalid');
      values.push(...pageRows);
      firstResult += pageRows.length;
      if (knownTotal === null ? pageRows.length < PAGE_SIZE : firstResult === knownTotal) break;
      if (firstResult >= MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
    }
    if (values.length > MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
    return values;
  })(), (async () => {
    const values: unknown[] = [];
    let firstResult = 0;
    let knownTotal: number | null = null;
    while (true) {
      const result = await erp('/v2/list', {
        objectType: 'ArContract', fields: RECEIVABLE_CONTRACT_FIELDS, criteriaStr,
        firstResult, maxResult: PAGE_SIZE, page: true,
      }) as { data?: { page?: { count?: unknown }; list?: unknown } };
      const pageRows = result.data?.list;
      const total = result.data?.page?.count;
      if (!Array.isArray(pageRows) || pageRows.length > PAGE_SIZE
        || (total !== undefined && (!Number.isSafeInteger(total) || Number(total) < 0))) {
        fail('qiqi_business_contract_page_invalid');
      }
      if (typeof total === 'number') {
        if (knownTotal !== null && total !== knownTotal) fail('qiqi_business_contract_page_invalid');
        knownTotal = total;
        if (total > MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
      }
      if (knownTotal !== null && (firstResult + pageRows.length > knownTotal
        || (!pageRows.length && firstResult < knownTotal))) fail('qiqi_business_contract_page_invalid');
      values.push(...pageRows);
      firstResult += pageRows.length;
      if (knownTotal === null ? pageRows.length < PAGE_SIZE : firstResult === knownTotal) break;
      if (firstResult >= MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
    }
    if (values.length > MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
    return values;
  })()]);
  const receivableContracts = parseReceivableContractScopeRows(contractRows, ids);
  const projects = parseProjectBusinessRows(rows, ids, receivableContracts);
  const linkedContractIds = new Set(projects.flatMap(project => project.contracts.map(contract => contract.id)));
  const unlinkedContracts = parseUnlinkedContractBusinessRows(contractRows, ids, linkedContractIds);
  if (capture) { capture.projects = rows; capture.contracts = contractRows; }
  return [...projects, ...unlinkedContracts];
}

async function buildCustomerView(input: {
  recordId: string;
  accountName: string;
  erpCustomer: ErpCustomer;
  projects: readonly ProjectBusinessSnapshot[];
  asOfDate: string;
  dataVisibility?: CustomerBusinessView['dataVisibility'];
}): Promise<CustomerBusinessView> {
  return createCustomerBusinessView({
    recordId: input.recordId,
    accountName: input.accountName,
    erpCustomerId: input.erpCustomer.id,
    erpCustomerName: input.erpCustomer.name,
    projects: input.projects.filter(project => project.customerId === input.erpCustomer.id),
    asOfDate: input.asOfDate,
    dataVisibility: input.dataVisibility,
  });
}

export async function readCustomerBusinessView(recordId: string): Promise<CustomerBusinessView> {
  return (await readCustomerBusinessContext(recordId)).business;
}

/** 长缓存只复用同一客户映射和当前人员；命中仍复验CRM及ERP客户可见性。 */
export async function readCustomerBusinessCacheScope(recordId: string) {
  validateId(recordId, 'record_id_invalid');
  const account = await getRecord('accounts', recordId);
  if (account.objectSlug !== 'accounts' || account.recordId !== recordId) fail('operating_snapshot_account_mismatch');
  const client = getQiqiClientForWorkspace({ reuseIdentity: true });
  const set = await currentCustomerSet(client);
  if (!set) fail('customer_mapping_set_missing');
  let link;
  try { link = await lookupLink(set.id, { localId: recordId }); }
  catch (error) { if (error instanceof OpenApiDataError && error.status === 404) fail('customer_mapping_missing'); throw error; }
  if (link.localId !== recordId || link.setId !== set.id) fail('customer_mapping_missing');
  const member = await resolveCurrentUserPersonnel(client, set.externalTenantId);
  return {
    identity: [set.id, set.revision, link.id, link.revision, link.externalId, member.setId, member.linkId, member.revision, member.externalId],
    customerId: link.externalId,
    verify: async (projectIds: string[] = []) => {
      const erp = await createCurrentUserErp(client);
      projectIds.forEach(id => validateId(id, 'project_id_invalid'));
      const [customers, response] = await Promise.all([
        readErpCustomers([link.externalId], erp),
        projectIds.length ? erp('/v2/list', { objectType: 'Project', fields: ['id'],
          criteriaStr: projectIds.map(id => `id = '${id}'`).join(' or '), firstResult: 0, maxResult: 21, page: true }) as Promise<{data?:{list?:unknown}}> : Promise.resolve(null),
      ]);
      if (!customers.has(link.externalId)) fail('customer_cache_not_visible');
      if (projectIds.length) {
        const rows = response?.data?.list;
        if (!Array.isArray(rows) || rows.length !== projectIds.length || rows.some(row => !projectIds.includes(String(row?.id)))) fail('customer_cache_project_not_visible');
      }
    },
  };
}

/** App内部同次调用复用已核定的自然人ERP客户端；不将客户端或凭据返回到Server Function的JSON。 */
export async function readCustomerBusinessContext(recordId: string) {
  validateId(recordId, 'record_id_invalid');
  const [recordResult, snapshotResult] = await Promise.allSettled([
    getRecord('accounts', recordId), readCustomerSnapshot(recordId),
  ]);
  if (recordResult.status === 'rejected') throw recordResult.reason;
  if (snapshotResult.status === 'rejected') throw snapshotResult.reason;
  const localRecord = recordResult.value;
  const snapshot = snapshotResult.value;
  const {erp,...facts}=snapshot;
  return {business:await buildCustomerView({ ...facts, recordId, accountName: localRecord.displayLabel || recordId }),erp};
}

/** 共享快照编排复用同一人员身份与完整分页；原始行仅在 App 服务端解析，不交给客户端。 */
export async function readCustomerBusinessDataset(recordId: string) {
  validateId(recordId, 'record_id_invalid');
  const account = await getRecord('accounts', recordId);
  if (account.objectSlug !== 'accounts' || account.recordId !== recordId) fail('operating_snapshot_account_mismatch');
  const raw: BusinessRows = { projects: [], contracts: [] };
  const snapshot = await readCustomerSnapshot(recordId, raw);
  if (snapshot.dataVisibility === 'not-visible') fail('operating_snapshot_customer_not_visible');
  return { recordId, accountName: account.displayLabel, erpCustomer: snapshot.erpCustomer, ...raw };
}

async function readCustomerSnapshot(recordId: string, capture?: BusinessRows) {
  const client = getQiqiClientForWorkspace({ reuseIdentity: true });
  const set = await currentCustomerSet(client);
  if (!set) fail('customer_mapping_set_missing');
  let link;
  try {
    link = await lookupLink(set.id, { localId: recordId });
  } catch (error) {
    if (error instanceof OpenApiDataError && error.status === 404) fail('customer_mapping_missing');
    throw error;
  }
  const erp = await createCurrentUserErp(client);
  const customers = await readErpCustomers([link.externalId], erp);
  const erpCustomer = customers.get(link.externalId);
  // 企企统计截点采用上海业务日，午夜后不能继续按UTC上一天扣减实际工时。
  const asOfDate = new Date(Date.now()+8*3600000).toISOString().slice(0, 10);
  if (!erpCustomer) {
    // 个人身份查询不到已映射客户时，企企不会区分记录不存在与数据权限不可见。
    // 不回退 Workspace 管理员身份，按当前人员的可见数据为空返回，避免越权泄露。
    console.warn('qiqi_customer_not_visible_for_current_user', { recordId });
    return {
      erpCustomer: { id: link.externalId, name: '' },
      projects: [],
      asOfDate,
      dataVisibility: 'not-visible' as const,
      erp,
    };
  }
  const projects = await readProjectBusiness([erpCustomer.id], erp, capture);
  return { erpCustomer, projects, asOfDate, erp };
}
