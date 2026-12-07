import { getCurrentUser, kv } from '@77-zhike/app-sdk/server';
import { getCurrentUserErpSession, type CurrentUserErpRequest } from './erp-api.js';
import { queryQiqiErpList as queryErpList, type QiqiErpFieldSpec as ErpFieldSpec } from '@77-zhike/app-sdk/server';
import { readErpCustomersById, RECEIVABLE_CONTRACT_FIELDS } from './business-view.js';
import { parseBusinessCurrency, parseBusinessDate } from './business-data.js';
import { financialAmount, financialId, financialRow } from './customer-financial-data.js';

export type ErpCustomerSnapshot = {
  /** 在纯 ERX 模式下直接对应企企 ERP Customer.id。 */
  accountId: string;
  customerCode: string | null;
  customerName: string;
  currencyCode: string | null;
  snapshotDate: string;
  contractCount: number;
  contractGross: number | null;
  received: number | null;
  outstanding: number | null;
  overdueReceivables: number | null;
};

export type ErpCurrencyTotals = {
  currencyCode: string;
  contractCount: number;
  contractGross: number;
  received: number;
  outstanding: number;
  overdueReceivables: number;
};

export type OperatingErpMap = {
  directory: {
    items: { id: string; code: string; name: string }[];
    readAt: string;
  };
  erp: {
    status: 'ready';
    items: ErpCustomerSnapshot[];
    /** 按合同原币精确分桶汇总（绝不跨币种相加，供多币种租户按本位币展示总览雷达）。 */
    byCurrency?: ErpCurrencyTotals[];
    /** 当历史已结案合同或项目超出单次扫描预算（500 份合同 / 500 个项目）时为 true，优先完整覆盖生效中单据。 */
    truncated?: boolean;
    totalContracts?: number;
  };
  erpFailed: boolean;
};

const PAGE_SIZE = 100;
const MAX_CONTRACTS = 500;
const MAX_PROJECTS = 500;
const MAP_CACHE_TTL_SECONDS = 300;

async function hash(value: unknown) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
    .map(v => v.toString(16).padStart(2, '0'))
    .join('');
}

function addCents(a: number, b: number) {
  return Math.round(Math.round(a * 100) + Math.round(b * 100)) / 100;
}

async function scanBoundedRows(
  erp: CurrentUserErpRequest,
  objectType: 'ArContract' | 'Project',
  fields: readonly ErpFieldSpec[],
  criteriaStr: string,
  variables: Record<string, unknown>,
  budget: number,
): Promise<{ rows: Record<string, unknown>[]; total: number; truncated: boolean }> {
  const rows: Record<string, unknown>[] = [];
  let firstResult = 0;
  let total: number | null = null;
  let truncated = false;

  while (rows.length < budget) {
    const batchMax = Math.min(PAGE_SIZE, budget - rows.length);
    const { list: page, total: count } = await queryErpList(erp, {
      objectType,
      fields,
      criteriaStr,
      variables,
      firstResult,
      maxResult: batchMax,
    });
    if (!Array.isArray(page) || page.length > batchMax) {
      throw new Error(
        objectType === 'ArContract' ? 'qiqi_operating_contract_page_invalid' : 'qiqi_operating_project_page_invalid',
      );
    }
    if (Number.isSafeInteger(count)) {
      total = count;
    }
    for (const item of page) rows.push(financialRow(item));
    firstResult += page.length;
    if (page.length === 0 || (total === null ? page.length < batchMax : firstResult >= total)) {
      break;
    }
    if (rows.length >= budget && (total === null || firstResult < total)) {
      truncated = true;
      break;
    }
  }
  if (total !== null && total > rows.length) {
    truncated = true;
  }
  return { rows, total: total ?? rows.length, truncated };
}

/**
 * 直接从企企 ERP `/erx/api/v1/graphql` 读取当前成员可见的客户目录与正向应收合同快照。
 * - 零 CRM 对象与零 LinkSet 依赖；
 * - 优先完整扫描生效中（`BillStatus.effective`）单据，再在预算内补充已结案（`BillStatus.closed`）单据；超限时优雅降级标注 `truncated` 而非令首页崩溃；
 * - 多币种客户严格不混加（金额置为 null 保留目录与合同笔数）；
 * - 按 (apiOrigin, externalTenantId, workspaceMemberId, externalUserId) 短期隔离缓存 5 分钟。
 */
export async function readOperatingMap(
  options: { forceRefresh?: boolean; accountId?: string; maxContracts?: number } = {},
): Promise<OperatingErpMap> {
  const session = await getCurrentUserErpSession();
  const memberId = getCurrentUser().workspaceMemberId;
  const maxContracts = options.maxContracts ?? MAX_CONTRACTS;
  const scopeKey = `erx-operating-map-v3:${(
    await hash([
      session.apiOrigin,
      session.externalTenantId,
      memberId,
      session.externalUserId,
      options.accountId ?? 'all',
      maxContracts,
    ])
  ).slice(0, 40)}`;

  if (!options.forceRefresh) {
    try {
      const cached = await kv.get(scopeKey);
      if (cached) {
        const parsed = JSON.parse(cached) as OperatingErpMap;
        if (parsed?.erp?.status === 'ready' && Array.isArray(parsed.directory?.items)) {
          return parsed;
        }
      }
    } catch {
      // 缓存不可读时直接回源读取实时 ERP。
    }
  }

  const erp = session.erp;
  const scopedCustomerId = options.accountId ? financialId(options.accountId) : null;
  const customerPrefix = scopedCustomerId ? 'customerId = :customerId and ' : '';
  const baseVars = scopedCustomerId ? { customerId: scopedCustomerId } : {};

  const [contractScan, projectScan] = await Promise.all([
    (async () => {
      const effective = await scanBoundedRows(
        erp,
        'ArContract',
        RECEIVABLE_CONTRACT_FIELDS,
        `${customerPrefix}billStatus = :billStatus`,
        { ...baseVars, billStatus: 'BillStatus.effective' },
        maxContracts,
      );
      if (effective.rows.length >= maxContracts) {
        return {
          rows: effective.rows,
          total: effective.total,
          truncated: true,
        };
      }
      const closed = await scanBoundedRows(
        erp,
        'ArContract',
        RECEIVABLE_CONTRACT_FIELDS,
        `${customerPrefix}billStatus = :billStatus`,
        { ...baseVars, billStatus: 'BillStatus.closed' },
        maxContracts - effective.rows.length,
      );
      return {
        rows: [...effective.rows, ...closed.rows],
        total: effective.total + closed.total,
        truncated: effective.truncated || closed.truncated,
      };
    })(),
    scanBoundedRows(
      erp,
      'Project',
      ['id', 'customerId'],
      `${customerPrefix}billStatus in :activeStatuses`,
      { ...baseVars, activeStatuses: ['BillStatus.effective', 'BillStatus.closed'] },
      MAX_PROJECTS,
    ),
  ]);

  const contractRows = contractScan.rows;
  const projectRows = projectScan.rows;
  const truncated = contractScan.truncated || projectScan.truncated;

  const customerIdSet = new Set<string>();
  if (options.accountId) customerIdSet.add(financialId(options.accountId));
  for (const row of contractRows) {
    if (typeof row.customerId === 'string' && row.customerId) customerIdSet.add(financialId(row.customerId));
  }
  for (const row of projectRows) {
    if (typeof row.customerId === 'string' && row.customerId) customerIdSet.add(financialId(row.customerId));
  }

  const customersMap = await readErpCustomersById([...customerIdSet], erp);
  const asOfDate = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const readAt = new Date().toISOString();

  type Bucket = {
    currencies: Set<string>;
    contractCount: number;
    gross: number;
    received: number;
    outstanding: number;
    overdue: number;
  };
  const buckets = new Map<string, Bucket>();
  const currencyBuckets = new Map<string, ErpCurrencyTotals>();

  for (const row of contractRows) {
    const customerId = typeof row.customerId === 'string' && row.customerId ? financialId(row.customerId) : null;
    if (!customerId || !customersMap.has(customerId)) continue;
    const gross = financialAmount(row.originAmount ?? 0);
    // 仅统计正向应收合同，过滤负向红冲调整单。
    if (gross < 0) continue;
    const received = financialAmount(row.originReceiptAmount ?? 0);
    const outstanding = Math.max(0, addCents(gross, -received));
    const { code: currencyCode } = parseBusinessCurrency(row.currency);

    let overdue = 0;
    const settlements = Array.isArray(row.arContractSettlementItems) ? row.arContractSettlementItems : [];
    for (const rawItem of settlements) {
      const item = financialRow(rawItem);
      const dueDate = parseBusinessDate(item.settlementDate, 'qiqi_settlement_date_invalid');
      const planAmount = financialAmount(item.originAmount ?? 0);
      const planReceived = financialAmount(item.originReceiptAmount ?? 0);
      const unpaid = Math.max(0, addCents(planAmount, -planReceived));
      if (dueDate && dueDate < asOfDate && unpaid > 0) {
        overdue = addCents(overdue, unpaid);
      }
    }
    const cappedOverdue = Math.min(outstanding, overdue);

    let curBucket = currencyBuckets.get(currencyCode);
    if (!curBucket) {
      curBucket = {
        currencyCode,
        contractCount: 0,
        contractGross: 0,
        received: 0,
        outstanding: 0,
        overdueReceivables: 0,
      };
      currencyBuckets.set(currencyCode, curBucket);
    }
    curBucket.contractCount += 1;
    curBucket.contractGross = addCents(curBucket.contractGross, gross);
    curBucket.received = addCents(curBucket.received, received);
    curBucket.outstanding = addCents(curBucket.outstanding, outstanding);
    curBucket.overdueReceivables = addCents(curBucket.overdueReceivables, cappedOverdue);

    let bucket = buckets.get(customerId);
    if (!bucket) {
      bucket = { currencies: new Set(), contractCount: 0, gross: 0, received: 0, outstanding: 0, overdue: 0 };
      buckets.set(customerId, bucket);
    }
    bucket.currencies.add(currencyCode);
    bucket.contractCount += 1;
    bucket.gross = addCents(bucket.gross, gross);
    bucket.received = addCents(bucket.received, received);
    bucket.outstanding = addCents(bucket.outstanding, outstanding);
    bucket.overdue = addCents(bucket.overdue, cappedOverdue);
  }

  const directoryItems = [...customersMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const erpItems: ErpCustomerSnapshot[] = [];
  for (const customer of directoryItems) {
    const bucket = buckets.get(customer.id);
    if (!bucket) {
      erpItems.push({
        accountId: customer.id,
        customerCode: customer.code || null,
        customerName: customer.name,
        currencyCode: 'CNY',
        snapshotDate: asOfDate,
        contractCount: 0,
        contractGross: 0,
        received: 0,
        outstanding: 0,
        overdueReceivables: 0,
      });
      continue;
    }
    const singleCurrency = bucket.currencies.size === 1 ? [...bucket.currencies][0]! : null;
    erpItems.push({
      accountId: customer.id,
      customerCode: customer.code || null,
      customerName: customer.name,
      currencyCode: singleCurrency,
      snapshotDate: asOfDate,
      contractCount: bucket.contractCount,
      contractGross: singleCurrency ? bucket.gross : null,
      received: singleCurrency ? bucket.received : null,
      outstanding: singleCurrency ? bucket.outstanding : null,
      overdueReceivables: singleCurrency ? bucket.overdue : null,
    });
  }

  const byCurrency = [...currencyBuckets.values()].sort((a, b) =>
    a.currencyCode === 'CNY' ? -1 : b.currencyCode === 'CNY' ? 1 : b.contractCount - a.contractCount,
  );

  const output: OperatingErpMap = {
    directory: { items: directoryItems, readAt },
    erp: {
      status: 'ready',
      items: erpItems,
      byCurrency,
      truncated,
      totalContracts: contractScan.total,
    },
    erpFailed: false,
  };
  try {
    const bytes = JSON.stringify(output);
    if (new TextEncoder().encode(bytes).length <= 60 * 1024) {
      await kv.set(scopeKey, bytes, { ttlInSeconds: MAP_CACHE_TTL_SECONDS });
    }
  } catch {
    // 缓存写失败不影响实时读取返回。
  }
  return output;
}
