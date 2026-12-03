import { getCurrentUser } from '@77-zhike/app-sdk/server';
import { getCurrentUserErpSession, type CurrentUserErpRequest } from './erp-api.js';
import {
  createCustomerBusinessView,
  parseReceivableContractScopeRows,
  parseProjectBusinessRows,
  parseUnlinkedContractBusinessRows,
  type CustomerBusinessView,
  type ProjectBusinessSnapshot,
} from './business-data.js';

const PAGE_SIZE = 100;
const MAX_PROJECTS = 500;
const MAX_CONTRACTS = 5_000;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export type ErpCustomer = { id: string; code: string; name: string };
type CurrentUserErp = CurrentUserErpRequest;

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

export const RECEIVABLE_CONTRACT_FIELDS = [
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

export async function readCustomerTenantId(): Promise<string> {
  return (await getCurrentUserErpSession()).externalTenantId;
}

/** 按 ERP 客户 ID 批量核验当前成员可见的企企客户名称与编码（每批最多 80 条）。 */
export async function readErpCustomersById(
  externalIds: readonly string[],
  erp: CurrentUserErp,
): Promise<Map<string, ErpCustomer>> {
  const ids = [...new Set(externalIds)];
  const customers = new Map<string, ErpCustomer>();
  if (!ids.length) return customers;
  ids.forEach(id => validateId(id, 'erp_customer_id_invalid'));
  for (let offset = 0; offset < ids.length; offset += 80) {
    const batch = ids.slice(offset, offset + 80);
    const result = await erp('/v2/list', {
      objectType: 'Customer',
      fields: ['id', 'code', 'name'],
      criteriaStr: batch.map(id => `id = '${id}'`).join(' or '),
      firstResult: 0,
      maxResult: Math.min(batch.length + 1, 100),
      page: true,
    }) as { data?: { list?: unknown } };
    const rows = result.data?.list;
    if (!Array.isArray(rows) || rows.length > batch.length) fail('qiqi_customer_page_invalid');
    for (const value of rows) {
      const row = value && typeof value === 'object' ? value as { id?: unknown; code?: unknown; name?: unknown } : {};
      if (
        typeof row.id !== 'string'
        || !batch.includes(row.id)
        || typeof row.name !== 'string'
        || !row.name.trim()
        || customers.has(row.id)
      ) {
        fail('qiqi_customer_page_invalid');
      }
      customers.set(row.id, {
        id: row.id,
        code: typeof row.code === 'string' ? row.code.trim() : '',
        name: row.name.trim(),
      });
    }
  }
  return customers;
}

type BusinessRows = { projects: unknown[]; contracts: unknown[] };

async function readProjectBusiness(
  customerIds: readonly string[],
  erp: CurrentUserErp,
  capture?: BusinessRows,
): Promise<ProjectBusinessSnapshot[]> {
  const ids = [...new Set(customerIds)];
  if (!ids.length) return [];
  ids.forEach(id => validateId(id, 'erp_customer_id_invalid'));
  const criteriaStr = ids.map(id => `customerId = '${id}'`).join(' or ');
  const [rows, contractRows] = await Promise.all([
    (async () => {
      const values: unknown[] = [];
      let firstResult = 0;
      let knownTotal: number | null = null;
      while (true) {
        const result = await erp('/v2/list', {
          objectType: 'Project',
          fields: PROJECT_FIELDS,
          criteriaStr,
          firstResult,
          maxResult: PAGE_SIZE,
          page: true,
        }) as { data?: { page?: { count?: unknown }; list?: unknown } };
        const pageRows = result.data?.list;
        const total = result.data?.page?.count;
        if (
          !Array.isArray(pageRows)
          || pageRows.length > PAGE_SIZE
          || (total !== undefined && (!Number.isSafeInteger(total) || Number(total) < 0))
        ) {
          fail('qiqi_business_project_page_invalid');
        }
        if (typeof total === 'number') {
          if (knownTotal !== null && total !== knownTotal) fail('qiqi_business_project_page_invalid');
          knownTotal = total;
          if (total > MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
        }
        if (
          knownTotal !== null
          && (firstResult + pageRows.length > knownTotal || (!pageRows.length && firstResult < knownTotal))
        ) {
          fail('qiqi_business_project_page_invalid');
        }
        values.push(...pageRows);
        firstResult += pageRows.length;
        if (knownTotal === null ? pageRows.length < PAGE_SIZE : firstResult === knownTotal) break;
        if (firstResult >= MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
      }
      if (values.length > MAX_PROJECTS) fail('qiqi_business_project_limit_exceeded');
      return values;
    })(),
    (async () => {
      const values: unknown[] = [];
      let firstResult = 0;
      let knownTotal: number | null = null;
      while (true) {
        const result = await erp('/v2/list', {
          objectType: 'ArContract',
          fields: RECEIVABLE_CONTRACT_FIELDS,
          criteriaStr,
          firstResult,
          maxResult: PAGE_SIZE,
          page: true,
        }) as { data?: { page?: { count?: unknown }; list?: unknown } };
        const pageRows = result.data?.list;
        const total = result.data?.page?.count;
        if (
          !Array.isArray(pageRows)
          || pageRows.length > PAGE_SIZE
          || (total !== undefined && (!Number.isSafeInteger(total) || Number(total) < 0))
        ) {
          fail('qiqi_business_contract_page_invalid');
        }
        if (typeof total === 'number') {
          if (knownTotal !== null && total !== knownTotal) fail('qiqi_business_contract_page_invalid');
          knownTotal = total;
          if (total > MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
        }
        if (
          knownTotal !== null
          && (firstResult + pageRows.length > knownTotal || (!pageRows.length && firstResult < knownTotal))
        ) {
          fail('qiqi_business_contract_page_invalid');
        }
        values.push(...pageRows);
        firstResult += pageRows.length;
        if (knownTotal === null ? pageRows.length < PAGE_SIZE : firstResult === knownTotal) break;
        if (firstResult >= MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
      }
      if (values.length > MAX_CONTRACTS) fail('qiqi_business_contract_limit_exceeded');
      return values;
    })(),
  ]);
  const receivableContracts = parseReceivableContractScopeRows(contractRows, ids);
  const projects = parseProjectBusinessRows(rows, ids, receivableContracts);
  const linkedContractIds = new Set(projects.flatMap(project => project.contracts.map(contract => contract.id)));
  const unlinkedContracts = parseUnlinkedContractBusinessRows(contractRows, ids, linkedContractIds);
  if (capture) {
    capture.projects = rows;
    capture.contracts = contractRows;
  }
  return [...projects, ...unlinkedContracts];
}

export async function readCustomerBusinessView(customerId: string): Promise<CustomerBusinessView> {
  return (await readCustomerBusinessContext(customerId)).business;
}

/** 纯 ERX 缓存作用域：直接按 ERP customerId 与当前成员身份隔离，命中时实时向企企复验客户及关联项目可见性。 */
export async function readCustomerBusinessCacheScope(customerId: string) {
  validateId(customerId, 'record_id_invalid');
  const session = await getCurrentUserErpSession();
  const memberId = getCurrentUser().workspaceMemberId;
  return {
    externalTenantId: session.externalTenantId,
    identity: [customerId, session.externalTenantId, memberId, session.externalUserId],
    customerId,
    verify: async (projectIds: string[] = []) => {
      const erp = session.erp;
      projectIds.forEach(id => validateId(id, 'project_id_invalid'));
      const [customers, response] = await Promise.all([
        readErpCustomersById([customerId], erp),
        projectIds.length
          ? erp('/v2/list', {
              objectType: 'Project',
              fields: ['id'],
              criteriaStr: projectIds.map(id => `id = '${id}'`).join(' or '),
              firstResult: 0,
              maxResult: 21,
              page: true,
            }) as Promise<{ data?: { list?: unknown } }>
          : Promise.resolve(null),
      ]);
      if (!customers.has(customerId)) fail('customer_cache_not_visible');
      if (projectIds.length) {
        const rows = response?.data?.list;
        if (
          !Array.isArray(rows)
          || rows.length !== projectIds.length
          || rows.some(row => !projectIds.includes(String((row as { id?: unknown })?.id)))
        ) {
          fail('customer_cache_project_not_visible');
        }
      }
    },
  };
}

export async function readCustomerBusinessContext(customerId: string) {
  validateId(customerId, 'record_id_invalid');
  const session = await getCurrentUserErpSession();
  const erp = session.erp;
  const customers = await readErpCustomersById([customerId], erp);
  const erpCustomer = customers.get(customerId);
  const asOfDate = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  if (!erpCustomer) {
    console.warn('qiqi_customer_not_visible_for_current_user', { customerId });
    return {
      business: createCustomerBusinessView({
        recordId: customerId,
        accountName: customerId,
        erpCustomerId: customerId,
        erpCustomerName: '',
        projects: [],
        asOfDate,
        dataVisibility: 'not-visible',
      }),
      erp,
    };
  }
  const projects = await readProjectBusiness([erpCustomer.id], erp);
  return {
    business: createCustomerBusinessView({
      recordId: erpCustomer.id,
      accountName: erpCustomer.name,
      erpCustomerId: erpCustomer.id,
      erpCustomerName: erpCustomer.name,
      projects: projects.filter(project => project.customerId === erpCustomer.id),
      asOfDate,
    }),
    erp,
  };
}
