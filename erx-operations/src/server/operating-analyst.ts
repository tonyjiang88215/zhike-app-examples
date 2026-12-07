import type { OperatingEconomics } from '../shared/operating-economics.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { readOperatingMap, type ErpCustomerSnapshot, type OperatingErpMap } from './operating-erp-map.js';
import { getCurrentUserErpSession } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { readErpCustomersById, RECEIVABLE_CONTRACT_FIELDS } from './business-view.js';
import { parseBusinessCurrency, parseBusinessDate } from './business-data.js';
import { financialAmount, financialId, financialRow } from './customer-financial-data.js';
import {
  analyzeEconomics,
  operatingObservationDate,
  metric,
  parseOperatingQuery,
  rounded,
  windowRows,
  type AnalysisRow,
  type AnalysisSource,
  type OperatingAnalysis,
} from '../shared/operating-analysis.js';

export type OperatingReadContext = { map: Promise<OperatingErpMap> };

export function createOperatingReadContext(map: Promise<OperatingErpMap> = readOperatingMap()): OperatingReadContext {
  return { map };
}

export async function analyzeOperating(
  input: unknown,
  preparedEconomics?: OperatingEconomics,
  reads?: OperatingReadContext,
): Promise<OperatingAnalysis> {
  const q = parseOperatingQuery(input), today = operatingObservationDate();
  const economics = preparedEconomics ?? await readOperatingEconomics();
  const needsCommercial = ['overview', 'receivables'].includes(q.view) && !q.projectId;
  const map = needsCommercial || q.accountId
    ? await (reads?.map ?? readOperatingMap(q.accountId ? { accountId: q.accountId } : {}))
    : null;
  if (q.accountId && !map?.directory.items.some(c => c.id === q.accountId)) {
    throw new Error('operating_analysis_scope_unavailable');
  }
  const result = analyzeEconomics(economics, { ...q, ...(q.view === 'receivables' ? { offset: 0 } : {}) }, today);
  if (q.accountId && map) {
    result.scope = map.directory.items.find(c => c.id === q.accountId)?.name ?? result.scope;
  }
  if (!needsCommercial || !map) return result;

  const customers = map.directory.items.filter(c => !q.accountId || c.id === q.accountId);
  const funds: ErpCustomerSnapshot[] = map.erp.items.filter(c => customers.some(a => a.id === c.accountId));
  const fundsById = new Map(funds.map(f => [f.accountId, f]));
  result.scope = q.accountId ? customers[0]!.name : '全部可读客户与项目';

  const currencies = [...new Set(funds.filter(f => f.contractCount > 0).map(f => f.currencyCode ?? 'unknown'))];
  const effectiveCurrency = currencies.length === 0 ? economics.currencyCode : currencies.length === 1 && currencies[0] !== 'unknown' ? currencies[0]! : null;
  if (effectiveCurrency) {
    for (const [key, label] of [
      ['contractGross', '客户合同金额'],
      ['received', '客户合同已回款'],
      ['outstanding', '客户合同待回款'],
      ['overdueReceivables', '收款计划逾期'],
    ] as const) {
      result.metrics.push(metric(`contract-${key}`, label, customers.map(c => fundsById.get(c.id)?.[key]), effectiveCurrency));
    }
    const overdue = funds.filter(f => f.overdueReceivables !== null && f.overdueReceivables > 0).sort((a, b) => b.overdueReceivables! - a.overdueReceivables!);
    if (overdue.length) {
      result.signals.push({
        kind: 'collection',
        label: '客户收款计划逾期',
        value: rounded(overdue.reduce((n, f) => n + f.overdueReceivables!, 0)),
        unit: effectiveCurrency,
        ids: overdue.map(f => f.accountId),
        basis: '企企应收合同收款计划口径，独立于项目利润报表，不作为项目入账收入或会计应收余额。',
      });
    }
    const outstanding = metric('outstanding', '待回款', customers.map(c => fundsById.get(c.id)?.outstanding), effectiveCurrency);
    const due = metric('overdue', '计划逾期', customers.map(c => fundsById.get(c.id)?.overdueReceivables), effectiveCurrency);
    if (outstanding.value !== undefined && outstanding.value > 0 && due.value !== undefined) {
      result.signals.push({
        kind: 'collection-share',
        label: '计划逾期占合同待回款',
        value: rounded(due.value / outstanding.value * 100),
        unit: '%',
        ids: overdue.map(f => f.accountId),
        basis: '仅同批客户应收合同口径；不判断客户支付能力，也不与项目报表收款相加。',
      });
    }
  }
  result.notes.push('客户应收合同资金与项目利润报表各自保留读取时间及口径，不能相加或从两者差值直接推导经营变化。');
  if (map.erp.truncated) {
    result.notes.push(
      `当前成员可见合同或项目超过单次总览扫描上限（合同总计 ${map.erp.totalContracts ?? '未知'} 份），已优先完整纳入生效中合同并在预算上限内汇总历史结案合同。`,
    );
  }
  result.sources.push({
    id: 'customer-contract-funds',
    label: '企企应收合同与收款计划',
    text: `本次${customers.length}个获权企企客户；合同汇总行${funds.length}项。观察日：${today}。各币种分别使用，不与项目报表金额相加。`,
  });
  if (!effectiveCurrency) {
    result.notes.push('存在多币种客户应收合同，本次不跨币种合并总额。');
  }
  if (q.view === 'receivables') {
    const rows: AnalysisRow[] = customers.map(c => {
      const f = fundsById.get(c.id);
      return {
        kind: 'customer',
        id: c.id,
        name: c.name,
        accountId: c.id,
        ...(f?.overdueReceivables == null ? {} : { value: f.overdueReceivables }),
        note: `合同待回款：${f?.outstanding ?? '未知'}；计划逾期：${f?.overdueReceivables ?? '未知'}；币种：${f?.currencyCode ?? '多币种'}；观察日：${f?.snapshotDate ?? today}`,
      };
    });
    if (effectiveCurrency) rows.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.id.localeCompare(b.id));
    else rows.forEach(r => { delete r.value; });
    return windowRows(
      { ...result, metrics: result.metrics.filter(m => m.key.startsWith('contract-')), signals: result.signals.filter(s => s.kind === 'collection') },
      rows,
      q.offset ?? 0,
    );
  }
  return result;
}

export type CustomerEvidenceQuery = {
  accountId: string;
  section: 'contracts' | 'settlements' | 'receipts';
  offset?: number;
};

export function parseCustomerEvidence(input: unknown): CustomerEvidenceQuery {
  const r = typeof input === 'string' ? JSON.parse(input) : input;
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).some(k => !['accountId', 'section', 'offset'].includes(k))) {
    throw new Error('operating_evidence_invalid');
  }
  if (typeof r.accountId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(r.accountId) || !['contracts', 'settlements', 'receipts'].includes(String(r.section))) {
    throw new Error('operating_evidence_invalid');
  }
  if (r.offset !== undefined && (!Number.isSafeInteger(r.offset) || r.offset < 0 || r.offset > 5000 || r.offset % 12)) {
    throw new Error('operating_evidence_invalid');
  }
  return r as CustomerEvidenceQuery;
}

/** 纯 ERX 客户原始单据依据读取：直接向企企 `/erx/api/v1/graphql` 读取该客户的应收合同、收款计划明细与实际收款单。 */
export async function readCustomerEvidence(input: unknown) {
  const q = parseCustomerEvidence(input);
  const customerId = financialId(q.accountId);
  const session = await getCurrentUserErpSession();
  const erp = session.erp;
  const customers = await readErpCustomersById([customerId], erp);
  const customer = customers.get(customerId);
  if (!customer) throw new Error('operating_evidence_scope_invalid');

  const today = operatingObservationDate();
  const activeStatuses = ['BillStatus.effective', 'BillStatus.closed'];
  const sources: AnalysisSource[] = [];
  const notes: string[] = [];

  if (q.section === 'contracts' || q.section === 'settlements') {
    const { list: rawList } = await queryErpList(erp, {
      objectType: 'ArContract',
      fields: RECEIVABLE_CONTRACT_FIELDS,
      criteriaStr: 'customerId = :customerId and billStatus in :activeStatuses',
      variables: { customerId, activeStatuses },
      firstResult: 0,
      maxResult: 100,
      includeTotal: false,
    });
    const rows = rawList.map(financialRow);
    if (q.section === 'contracts') {
      for (const row of rows) {
        const id = financialId(row.id);
        const code = String(row.code ?? id);
        const name = String(row.name ?? code);
        const { code: currency } = parseBusinessCurrency(row.currency);
        const gross = financialAmount(row.originAmount ?? 0);
        const received = financialAmount(row.originReceiptAmount ?? 0);
        const invoiced = financialAmount(row.originInvoiceAmount ?? 0);
        const endDate = parseBusinessDate(row.endDate, 'qiqi_contract_end_date_invalid') ?? '未设置到期日';
        sources.push({
          id: `contract:${id}`,
          label: `应收合同 ${code} · ${name}`,
          text: `合同编码：${code}；合同名称：${name}；币种：${currency}；合同金额：${gross}；已开票：${invoiced}；已收款：${received}；合同结束日：${endDate}。`,
          objectSlug: 'ArContract',
          recordId: id,
        });
      }
      notes.push(`已读取客户「${customer.name}」在企企 ERP 中的生效/结案应收合同共 ${sources.length} 份。`);
    } else {
      for (const row of rows) {
        const contractCode = String(row.code ?? row.id ?? '');
        const contractName = String(row.name ?? contractCode);
        const { code: currency } = parseBusinessCurrency(row.currency);
        const items = Array.isArray(row.arContractSettlementItems) ? row.arContractSettlementItems.map(financialRow) : [];
        for (const item of items) {
          const itemId = financialId(item.id);
          const dueDate = parseBusinessDate(item.settlementDate, 'qiqi_settlement_date_invalid') ?? '未设置计划日期';
          const planAmount = financialAmount(item.originAmount ?? 0);
          const planReceived = financialAmount(item.originReceiptAmount ?? 0);
          const unpaid = Math.max(0, Math.round((planAmount - planReceived) * 100) / 100);
          const statusText = unpaid <= 0 ? '已结清' : dueDate !== '未设置计划日期' && dueDate < today ? '计划日期已过且尚未收齐' : '未到期或待收款';
          sources.push({
            id: `settlement:${itemId}`,
            label: `收款计划 ${contractCode} · 计划日 ${dueDate}`,
            text: `所属合同：${contractCode}（${contractName}）；计划收款日：${dueDate}；币种：${currency}；计划金额：${planAmount}；已核销收款：${planReceived}；待收差额：${unpaid}；状态：${statusText}。`,
            objectSlug: 'ArContract',
            recordId: financialId(row.id),
          });
        }
      }
      notes.push(`已读取客户「${customer.name}」的应收合同收款计划节点共 ${sources.length} 条（观察日 ${today}）；计划日期已过不直接证明争议或违约，请结合收款单核对最新到账。`);
    }
  } else {
    const { list: rawList } = await queryErpList(erp, {
      objectType: 'ReceiptItem',
      fields: [
        'id',
        'originRcAmount',
        { fieldName: 'rcCurrency', fields: ['id', 'code', 'name'] },
        { fieldName: 'receipt', fields: ['id', 'code', 'billStatus', 'businessDate', 'transObjectId'] },
      ],
      criteriaStr: 'receipt.transObjectCustomer.id = :customerId and receipt.billStatus in :activeStatuses',
      variables: { customerId, activeStatuses },
      firstResult: 0,
      maxResult: 100,
      includeTotal: false,
    });
    const rows = rawList.map(financialRow);
    for (const row of rows) {
      const itemId = financialId(row.id);
      const parent = financialRow(row.receipt);
      const receiptId = financialId(parent.id);
      const receiptCode = String(parent.code ?? receiptId);
      const bizDate = parseBusinessDate(parent.businessDate, 'qiqi_receipt_date_invalid') ?? '日期未提供';
      const { code: currency } = parseBusinessCurrency(row.rcCurrency);
      const amount = financialAmount(row.originRcAmount ?? 0);
      sources.push({
        id: `receipt:${itemId}`,
        label: `收款单 ${receiptCode} · ${bizDate}`,
        text: `收款单号：${receiptCode}；业务日期：${bizDate}；收款币种：${currency}；本次收款金额：${amount}。`,
        objectSlug: 'Receipt',
        recordId: receiptId,
      });
    }
    notes.push(`已读取客户「${customer.name}」在企企 ERP 中的实际收款单明细共 ${sources.length} 条，可用于反证或核对近期是否已有到账。`);
  }

  const offset = q.offset ?? 0;
  if (offset && offset >= sources.length) throw new Error('operating_evidence_offset_invalid');
  return {
    type: 'operating-evidence-v1' as const,
    accountId: customer.id,
    accountName: customer.name,
    section: q.section,
    readAt: new Date().toISOString(),
    asOfDate: today,
    sources: sources.slice(offset, offset + 12),
    totalSources: sources.length,
    offset,
    ...(offset + 12 < sources.length ? { nextOffset: offset + 12 } : {}),
    notes,
  };
}
