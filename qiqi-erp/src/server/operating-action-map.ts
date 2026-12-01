import { cachedCustomer } from './customer-business-cache.js';
import { actionCustomerScope } from './project-actions.js';
import { allPages } from './mappings/pages.js';
import { getRecord, listRecords } from './zhike-open-api.js';
import { projectCustomer } from './customer-operations/model.js';
import type { CustomerBusinessView } from './business-data.js';
import type { ErpCustomerSnapshot } from './customer-operations/erp-source.js';

/** 全局 Action 不刷新逐客快照；最多核验2客已有个人缓存，为身份/Link/项目重验留出请求预算。 */
const MAX_CACHED_CUSTOMERS = 2;
export async function readActionOperatingMap(accountId: string | undefined, includeFunds: boolean) {
  const records = accountId ? [await getRecord('accounts', accountId)] : await allPages(cursor => listRecords('accounts', { limit: 100, ...(cursor ? { cursor } : {}) }));
  const customers = records.map(projectCustomer);
  if (new Set(customers.map(c => c.id)).size !== customers.length || accountId && (customers.length !== 1 || customers[0]!.id !== accountId)) throw new Error('operating_account_identity_mismatch');
  const funds: ErpCustomerSnapshot[] = [], verify: (() => Promise<void>)[] = [], basis: unknown[] = [];
  if (includeFunds) for (const customer of customers.slice(0, MAX_CACHED_CUSTOMERS)) {
    try {
      const scope = (await actionCustomerScope({ object: 'accounts', recordId: customer.id }))!;
      const value = await cachedCustomer<CustomerBusinessView>('summary', { recordId: customer.id }, async () => { throw new Error('operating_action_member_snapshot_missing'); });
      if (value.dataVisibility !== 'visible' || value.recordId !== customer.id || value.erpCustomerId !== scope.customerId || !value.cacheInfo?.hit) continue;
      verify.push(scope.verify);
      basis.push([customer.id, value.currencyCode, value.cacheInfo.capturedAt, value.contractAmount, value.receivedAmount, value.outstandingAmount, value.overdueAmount]);
      funds.push({ accountId: customer.id, recordId: customer.id, amountBasis: 'contract-outstanding', currencyCode: value.currencyCode,
        customerCode: null, customerName: customer.name, snapshotDate: value.cacheInfo.capturedAt, scope: '当前人员客户经营缓存',
        contractGross: value.contractAmount, contractNet: null, received: value.receivedAmount, outstanding: value.outstandingAmount,
        overdueReceivables: value.overdueAmount, payable: null, labor: null, expenses: null, allocatedExpenses: null,
        projectCount: value.projectCount, activeProjects: null, closedProjects: null, overdueProjects: null,
        contractStatus: null, contractExpiresAt: null, coverage: '当前人员客户经营快照；缺失不是零', profitBoundary: '合同资金不代表收入成本或客户利润' });
    } catch {
      // 无个人缓存、映射缺失或不可见都不能换用共享合同金额，也不隐式刷新。
    }
  }
  const missing = customers.length - funds.length;
  return { map: { directory: { items: customers }, erp: { status: 'ready' as const, items: funds } },
    basis: [customers.map(c => c.id), basis],
    incomplete: includeFunds && missing > 0,
    notes: includeFunds ? [`客户合同资金仅复用已核验的当前人员快照，本次最多检查${MAX_CACHED_CUSTOMERS}位客户，未启动逐客读取或共享刷新；已读${funds.length}位、${missing}位金额未提供。${missing ? '不能据此给出全局合同资金总额或完整排名；需要具体客户时请读取其客户经营。' : '与项目利润报表保持独立口径。'}`] : [],
    async verify() { for (const check of verify) await check(); },
  };
}
