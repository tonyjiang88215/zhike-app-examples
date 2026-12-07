export type BusinessRisk = 'healthy' | 'attention' | 'overdue';
export { currency as parseBusinessCurrency, dateOnly as parseBusinessDate };

export type ContractBusinessView = {
  kind: 'contract';
  id: string;
  billTypeId: string | null;
  code: string;
  name: string;
  projectId: string | null;
  projectBillTypeId: string | null;
  projectCode: string | null;
  projectName: string;
  contractAmount: number;
  invoicedAmount: number;
  receivedAmount: number;
  outstandingAmount: number;
  overdueAmount: number;
  dueDate: string;
  status: '履约中' | '回款中' | '已逾期' | '已结清';
};

export type CustomerBusinessView = {
  source: 'qiqi';
  /** 详情入口同次返回完整快照，避免摘要之后再串行调用财务函数。 */
  financialSnapshot?: import('./customer-financial-data.js').FinancialDetail;
  sourceLabel: string;
  /** 当前企企人员是否能在自己的数据权限范围内读取该客户。 */
  dataVisibility: 'visible' | 'not-visible';
  asOfDate: string;
  recordId: string;
  accountName: string;
  erpCustomerId: string;
  erpCustomerName: string;
  currencyCode: string;
  currencyLabel: string;
  risk: BusinessRisk;
  riskLabel: string;
  projectCount: number;
  contractCount: number;
  contractAmount: number;
  invoicedAmount: number;
  receivedAmount: number;
  outstandingAmount: number;
  overdueAmount: number;
  nextCollectionDate: string;
  contracts: ContractBusinessView[];
  note: string;
};

export type SettlementSnapshot = {
  id: string;
  contractId: string;
  settlementDate: string;
  amount: number;
  receivedAmount: number;
};

export type ContractSnapshot = {
  id: string;
  billTypeId: string | null;
  code: string;
  name: string;
  projectId: string;
  projectBillTypeId: string | null;
  projectCode: string;
  projectName: string;
  customerId: string;
  currencyCode: string;
  currencyLabel: string;
  endDate: string | null;
  amount: number;
  receivedAmount: number;
  invoicedAmount: number;
};

export type ProjectBusinessSnapshot = {
  kind: 'project' | 'unlinked-contracts';
  id: string;
  billTypeId: string | null;
  code: string;
  name: string;
  customerId: string;
  contracts: ContractSnapshot[];
  settlements: SettlementSnapshot[];
};

export type ReceivableContractScope = {
  id: string;
  billTypeId: string | null;
  customerId: string;
  projectOrgId: string | null;
  billStatus: string;
};

type RecordLike = Record<string, unknown>;
const INCLUDED_BILL_STATUSES = new Set(['BillStatus.effective', 'BillStatus.closed']);

function record(value: unknown): RecordLike | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordLike : null;
}

function requiredString(value: unknown, code: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(code);
  return value.trim();
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function amount(value: unknown, code: string) {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) throw new Error(code);
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function dateOnly(value: unknown, code: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  const raw = typeof value === 'string' ? requiredString(value, code) : null;
  const calendarDate = raw?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (calendarDate) {
    const year = Number(calendarDate[1]);
    const month = Number(calendarDate[2]);
    const day = Number(calendarDate[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
      throw new Error(code);
    }
    return calendarDate[0];
  }
  const parsed = typeof value === 'number' || (raw !== null && /^\d{10,13}$/.test(raw))
    ? new Date(Number(value) < 10_000_000_000 ? Number(value) * 1000 : Number(value))
    : new Date(raw ?? String(value));
  if (Number.isNaN(parsed.getTime())) throw new Error(code);
  // 企企 Date 字段表达东八区业务日历日，但 API 可能序列化为 UTC 时刻。
  // 必须按企企业务时区取年月日，不能直接截取 UTC ISO，否则会退到前一天。
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(parsed);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value;
  const year = part('year');
  const month = part('month');
  const day = part('day');
  if (!year || !month || !day) throw new Error(code);
  return `${year}-${month}-${day}`;
}

function currency(value: unknown) {
  const item = record(value);
  const rawCode = optionalString(item?.code)?.toUpperCase() ?? '';
  const name = optionalString(item?.name) ?? rawCode;
  const byName: Record<string, string> = {
    人民币: 'CNY', 美元: 'USD', 港币: 'HKD', 欧元: 'EUR', 英镑: 'GBP', 日元: 'JPY',
  };
  const code = byName[name] ?? (rawCode === 'RMB' ? 'CNY' : /^[A-Z]{3}$/.test(rawCode) ? rawCode : '');
  if (!code) throw new Error('qiqi_business_currency_unknown');
  return { code, label: name || code };
}

function uniqueById<T extends { id: string }>(values: readonly T[], conflictCode: string) {
  const result = new Map<string, T>();
  for (const value of values) {
    const previous = result.get(value.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(value)) throw new Error(conflictCode);
    result.set(value.id, value);
  }
  return [...result.values()];
}

/**
 * 校验正式应收合同的客户、组织和生效状态，用于约束 Project 关联视图的统计范围。
 */
export function parseReceivableContractScopeRows(
  values: unknown,
  allowedCustomerIds: readonly string[],
): ReceivableContractScope[] {
  if (!Array.isArray(values)) throw new Error('qiqi_business_contract_page_invalid');
  const allowed = new Set(allowedCustomerIds);
  return uniqueById(values.map((value): ReceivableContractScope => {
    const row = record(value);
    if (!row) throw new Error('qiqi_business_contract_page_invalid');
    const customerId = requiredString(row.customerId, 'qiqi_business_contract_page_invalid');
    if (!allowed.has(customerId)) throw new Error('qiqi_business_customer_scope_invalid');
    const billStatus = requiredString(row.billStatus, 'qiqi_business_contract_page_invalid');
    return {
      id: requiredString(row.id, 'qiqi_business_contract_page_invalid'),
      billTypeId: optionalString(row.billTypeId),
      customerId,
      projectOrgId: optionalString(row.projectOrgId),
      billStatus,
    };
  }), 'qiqi_business_contract_conflict');
}

/**
 * 校验企企 `/erx/api/v1/graphql` 返回的 Project 经营字段，拒绝缺字段或跨客户污染的数据。
 * Project 合同追踪同时包含应收、应付和拆分节点；只有匹配正式 ArContract 的合同才进入应收统计。
 * 金额均来自 TraceContractView 的原币口径；不同币种不会在后续汇总中混加。
 */
export function parseProjectBusinessRows(
  values: unknown,
  allowedCustomerIds: readonly string[],
  receivableContracts: readonly ReceivableContractScope[],
): ProjectBusinessSnapshot[] {
  if (!Array.isArray(values)) throw new Error('qiqi_business_project_page_invalid');
  const allowed = new Set(allowedCustomerIds);
  const receivableById = new Map(receivableContracts.map(contract => [contract.id, contract]));
  return values.map((value): ProjectBusinessSnapshot => {
    const row = record(value);
    if (!row) throw new Error('qiqi_business_project_page_invalid');
    const id = requiredString(row.id, 'qiqi_business_project_page_invalid');
    const billTypeId = optionalString(row.billTypeId);
    const code = optionalString(row.code) ?? id;
    const name = requiredString(row.name, 'qiqi_business_project_page_invalid');
    const customerId = requiredString(row.customerId, 'qiqi_business_project_page_invalid');
    const financialOrgId = optionalString(row.financialOrgId);
    if (!allowed.has(customerId)) throw new Error('qiqi_business_customer_scope_invalid');
    const contractRows = row.contractViews === null || row.contractViews === undefined ? [] : row.contractViews;
    const settlementRows = row.contractSettlementItems === null || row.contractSettlementItems === undefined
      ? [] : row.contractSettlementItems;
    if (!Array.isArray(contractRows) || !Array.isArray(settlementRows)) {
      throw new Error('qiqi_business_project_page_invalid');
    }
    const contracts = contractRows.flatMap((contractValue): ContractSnapshot[] => {
      const contract = record(contractValue);
      if (!contract) throw new Error('qiqi_business_project_page_invalid');
      // Project 的合同追踪视图中，拆分节点可能省略 customerId；此时继承已经过
      // 查询条件与项目行双重校验的客户。显式返回其他客户的节点仍不得进入统计。
      const explicitContractCustomerId = optionalString(contract.customerId);
      if (explicitContractCustomerId !== null && explicitContractCustomerId !== customerId) return [];
      const contractCustomerId = explicitContractCustomerId ?? customerId;
      const contractId = requiredString(contract.id, 'qiqi_business_project_page_invalid');
      const receivable = receivableById.get(contractId);
      // 项目关联不能证明合同属于应收；未匹配的应付合同和拆分节点不得继承项目范围进入统计。
      if (!receivable) return [];
      if (receivable.customerId !== contractCustomerId) {
        throw new Error('qiqi_business_customer_scope_invalid');
      }
      if (!INCLUDED_BILL_STATUSES.has(receivable.billStatus)) return [];
      const hasProjectOrg = financialOrgId !== null;
      const hasContractOrg = receivable.projectOrgId !== null;
      if (hasProjectOrg !== hasContractOrg) throw new Error('qiqi_business_organization_scope_invalid');
      if (hasProjectOrg && receivable.projectOrgId !== financialOrgId) return [];
      const contractAmount = amount(contract.originAmount, 'qiqi_business_project_page_invalid');
      if (contractAmount <= 0) return [];
      const contractCurrency = currency(contract.currency);
      return [{
        id: contractId,
        billTypeId: receivable.billTypeId,
        code: optionalString(contract.code) ?? '—',
        name: optionalString(contract.name) ?? optionalString(contract.code) ?? '未命名合同',
        projectId: optionalString(contract.projectId) ?? id,
        projectBillTypeId: billTypeId,
        projectCode: code,
        projectName: name,
        customerId: contractCustomerId,
        currencyCode: contractCurrency.code,
        currencyLabel: contractCurrency.label,
        endDate: dateOnly(contract.endDate, 'qiqi_business_project_page_invalid'),
        amount: contractAmount,
        receivedAmount: amount(contract.originReceiptAmount, 'qiqi_business_project_page_invalid'),
        invoicedAmount: amount(contract.originInvoiceAmount, 'qiqi_business_project_page_invalid'),
      }];
    });
    const eligibleContractIds = new Set(contracts.map(contract => contract.id));
    const settlements = settlementRows.flatMap((settlementValue): SettlementSnapshot[] => {
      const settlement = record(settlementValue);
      if (!settlement) throw new Error('qiqi_business_project_page_invalid');
      const contractId = requiredString(settlement.contractId, 'qiqi_business_project_page_invalid');
      if (!eligibleContractIds.has(contractId)) return [];
      const settlementAmount = amount(settlement.originAmount, 'qiqi_business_project_page_invalid');
      if (settlementAmount <= 0) return [];
      const settlementDate = dateOnly(settlement.settlementDate, 'qiqi_business_project_page_invalid');
      if (!settlementDate) return [];
      return [{
        id: requiredString(settlement.id, 'qiqi_business_project_page_invalid'),
        contractId,
        settlementDate,
        amount: settlementAmount,
        receivedAmount: amount(settlement.originReceiptAmount, 'qiqi_business_project_page_invalid'),
      }];
    });
    return { kind: 'project', id, billTypeId, code, name, customerId, contracts, settlements };
  });
}

/**
 * 将尚未进入项目视图的正式应收合同按合同客户归属收敛为虚拟分组。
 * 分组只影响展示；合同数量和金额仍保留逐份合同的事实口径。
 */
export function parseUnlinkedContractBusinessRows(
  values: unknown,
  allowedCustomerIds: readonly string[],
  linkedContractIds: ReadonlySet<string>,
): ProjectBusinessSnapshot[] {
  if (!Array.isArray(values)) throw new Error('qiqi_business_contract_page_invalid');
  const allowed = new Set(allowedCustomerIds);
  const entries = uniqueById(values.flatMap((value): Array<{
    id: string;
    contract: ContractSnapshot;
    settlements: SettlementSnapshot[];
  }> => {
    const row = record(value);
    if (!row) throw new Error('qiqi_business_contract_page_invalid');
    const id = requiredString(row.id, 'qiqi_business_contract_page_invalid');
    const customerId = requiredString(row.customerId, 'qiqi_business_contract_page_invalid');
    if (!allowed.has(customerId)) throw new Error('qiqi_business_customer_scope_invalid');
    const billStatus = requiredString(row.billStatus, 'qiqi_business_contract_page_invalid');
    // 项目客户可能未填写或项目不在当前查询结果中；项目引用不能作为排除客户应收合同的依据。
    // 只排除已经计入项目视图的合同，仍按正式应收合同的客户、生效状态与当前人员权限统计。
    if (linkedContractIds.has(id) || !INCLUDED_BILL_STATUSES.has(billStatus)) return [];
    const contractAmount = amount(row.originAmount, 'qiqi_business_contract_page_invalid');
    if (contractAmount <= 0) return [];
    const contractCurrency = currency(row.currency);
    const groupId = `unlinked-contracts-${customerId}`;
    const projectId = optionalString(row.projectId);
    const project = record(row.project);
    if (project && optionalString(project.id) !== projectId) {
      throw new Error('qiqi_business_contract_page_invalid');
    }
    const settlementRows = row.arContractSettlementItems === null
      || row.arContractSettlementItems === undefined ? [] : row.arContractSettlementItems;
    if (!Array.isArray(settlementRows)) throw new Error('qiqi_business_contract_page_invalid');
    const settlements = settlementRows.flatMap((settlementValue): SettlementSnapshot[] => {
      const settlement = record(settlementValue);
      if (!settlement) throw new Error('qiqi_business_contract_page_invalid');
      const explicitContractId = optionalString(settlement.contractId);
      if (explicitContractId !== null && explicitContractId !== id) {
        throw new Error('qiqi_business_contract_page_invalid');
      }
      const settlementAmount = amount(settlement.originAmount, 'qiqi_business_contract_page_invalid');
      if (settlementAmount <= 0) return [];
      const settlementDate = dateOnly(settlement.settlementDate, 'qiqi_business_contract_page_invalid');
      if (!settlementDate) return [];
      return [{
        id: requiredString(settlement.id, 'qiqi_business_contract_page_invalid'),
        contractId: id,
        settlementDate,
        amount: settlementAmount,
        receivedAmount: amount(settlement.originReceiptAmount, 'qiqi_business_contract_page_invalid'),
      }];
    });
    return [{
      id,
      contract: {
        id,
        billTypeId: optionalString(row.billTypeId),
        code: optionalString(row.code) ?? '—',
        name: optionalString(row.name) ?? optionalString(row.code) ?? '未命名合同',
        projectId: projectId ?? groupId,
        // 只读取合同已关联项目的展示资料，不据此改变项目客户归属或汇总金额。
        projectBillTypeId: projectId ? optionalString(project?.billTypeId) : null,
        projectCode: projectId ? optionalString(project?.code) ?? '' : '',
        projectName: projectId ? optionalString(project?.name) ?? '' : '',
        customerId,
        currencyCode: contractCurrency.code,
        currencyLabel: contractCurrency.label,
        endDate: dateOnly(row.endDate, 'qiqi_business_contract_page_invalid'),
        amount: contractAmount,
        receivedAmount: amount(row.originReceiptAmount, 'qiqi_business_contract_page_invalid'),
        invoicedAmount: amount(row.originInvoiceAmount, 'qiqi_business_contract_page_invalid'),
      },
      settlements,
    }];
  }), 'qiqi_business_contract_conflict');
  const byCustomer = new Map<string, { contracts: ContractSnapshot[]; settlements: SettlementSnapshot[] }>();
  for (const entry of entries) {
    const group = byCustomer.get(entry.contract.customerId) ?? { contracts: [], settlements: [] };
    group.contracts.push(entry.contract);
    group.settlements.push(...entry.settlements);
    byCustomer.set(entry.contract.customerId, group);
  }
  return [...byCustomer.entries()].map(([customerId, group]) => ({
    kind: 'unlinked-contracts',
    id: `unlinked-contracts-${customerId}`,
    billTypeId: null,
    code: '—',
    name: '应收合同',
    customerId,
    contracts: group.contracts,
    settlements: group.settlements,
  }));
}

function add(values: readonly number[]) {
  return Math.round((values.reduce((total, value) => total + value, 0) + Number.EPSILON) * 100) / 100;
}

function riskLabel(risk: BusinessRisk) {
  if (risk === 'overdue') return '存在逾期';
  if (risk === 'attention') return '待跟进回款';
  return '经营正常';
}

export function createCustomerBusinessView(input: {
  recordId: string;
  accountName: string;
  erpCustomerId: string;
  erpCustomerName: string;
  projects: readonly ProjectBusinessSnapshot[];
  asOfDate?: string;
  dataVisibility?: CustomerBusinessView['dataVisibility'];
}): CustomerBusinessView {
  const asOfDate = dateOnly(input.asOfDate ?? new Date().toISOString(), 'business_as_of_date_invalid');
  if (!asOfDate) throw new Error('business_as_of_date_invalid');
  if (input.projects.some(project => project.customerId !== input.erpCustomerId)) {
    throw new Error('qiqi_business_customer_scope_invalid');
  }
  const projects = uniqueById(input.projects, 'qiqi_business_project_conflict');
  const contracts = uniqueById(projects.flatMap(project => project.contracts), 'qiqi_business_contract_conflict');
  const settlements = uniqueById(projects.flatMap(project => project.settlements), 'qiqi_business_settlement_conflict');
  const unlinkedContractIds = new Set(projects
    .filter(project => project.kind === 'unlinked-contracts')
    .flatMap(project => project.contracts.filter(contract => contract.projectId === project.id)
      .map(contract => contract.id)));
  const currencyCounts = new Map<string, { label: string; count: number }>();
  for (const contract of contracts) {
    const entry = currencyCounts.get(contract.currencyCode);
    if (entry) entry.count += 1;
    else currencyCounts.set(contract.currencyCode, { label: contract.currencyLabel, count: 1 });
  }
  const sortedCurrencies = [...currencyCounts.entries()].sort(([codeA, a], [codeB, b]) =>
    codeA === 'CNY' ? -1 : codeB === 'CNY' ? 1 : b.count - a.count,
  );
  const [currencyCode, primaryMeta] = sortedCurrencies[0] ?? ['CNY', { label: '人民币', count: 0 }];
  const currencyLabel = primaryMeta.label;
  const unmixedCurrencies = sortedCurrencies.slice(1).map(([code]) => code);
  const scopedContracts = unmixedCurrencies.length > 0
    ? contracts.filter(contract => contract.currencyCode === currencyCode)
    : contracts;
  const scopedContractIds = new Set(scopedContracts.map(contract => contract.id));
  const scopedSettlements = unmixedCurrencies.length > 0
    ? settlements.filter(settlement => scopedContractIds.has(settlement.contractId))
    : settlements;
  const settlementByContract = new Map<string, SettlementSnapshot[]>();
  for (const settlement of scopedSettlements) {
    const rows = settlementByContract.get(settlement.contractId) ?? [];
    rows.push(settlement);
    settlementByContract.set(settlement.contractId, rows);
  }
  const contractViews = scopedContracts.map((contract): ContractBusinessView => {
    const unlinked = unlinkedContractIds.has(contract.id);
    const contractSettlements = settlementByContract.get(contract.id) ?? [];
    const outstandingAmount = Math.max(0, amount(contract.amount - contract.receivedAmount,
      'qiqi_business_amount_invalid'));
    const openSettlements = contractSettlements.map(settlement => ({
      ...settlement,
      outstanding: Math.max(0, amount(settlement.amount - settlement.receivedAmount,
        'qiqi_business_amount_invalid')),
    })).filter(settlement => settlement.outstanding > 0);
    const overdueSettlements = openSettlements.filter(settlement => settlement.settlementDate < asOfDate);
    const futureSettlements = openSettlements.filter(settlement => settlement.settlementDate >= asOfDate)
      .sort((left, right) => left.settlementDate.localeCompare(right.settlementDate));
    const overdueAmount = Math.min(outstandingAmount, add(overdueSettlements.map(item => item.outstanding)));
    const dueDate = (overdueSettlements.sort((left, right) => left.settlementDate.localeCompare(right.settlementDate))[0]
      ?? futureSettlements[0])?.settlementDate ?? '—';
    const status: ContractBusinessView['status'] = outstandingAmount === 0 ? '已结清'
      : overdueAmount > 0 ? '已逾期' : contract.receivedAmount > 0 ? '回款中' : '履约中';
    return {
      kind: 'contract',
      id: contract.id,
      billTypeId: contract.billTypeId,
      code: contract.code,
      name: contract.name,
      projectId: unlinked ? null : contract.projectId,
      projectBillTypeId: unlinked ? null : contract.projectBillTypeId,
      projectCode: unlinked ? null : contract.projectCode,
      projectName: unlinked ? '无项目' : contract.projectName,
      contractAmount: contract.amount,
      invoicedAmount: contract.invoicedAmount,
      receivedAmount: contract.receivedAmount,
      outstandingAmount,
      overdueAmount,
      dueDate,
      status,
    };
  });
  const visibleContractViews = [...contractViews];
  visibleContractViews.sort((left, right) => {
    if (left.status === '已逾期' && right.status !== '已逾期') return -1;
    if (right.status === '已逾期' && left.status !== '已逾期') return 1;
    return left.dueDate.localeCompare(right.dueDate);
  });
  const contractAmount = add(contractViews.map(item => item.contractAmount));
  const receivedAmount = add(contractViews.map(item => item.receivedAmount));
  const invoicedAmount = add(contractViews.map(item => item.invoicedAmount));
  const outstandingAmount = add(contractViews.map(item => item.outstandingAmount));
  const overdueAmount = add(contractViews.map(item => item.overdueAmount));
  const futureDates = scopedSettlements.filter(item => item.settlementDate >= asOfDate
    && item.amount > item.receivedAmount).map(item => item.settlementDate).sort();
  const risk: BusinessRisk = overdueAmount > 0 ? 'overdue'
    : contractAmount > 0 && outstandingAmount / contractAmount > 0.35 ? 'attention' : 'healthy';
  return {
    source: 'qiqi',
    sourceLabel: '企企实时经营数据',
    dataVisibility: input.dataVisibility ?? 'visible',
    asOfDate,
    recordId: input.recordId,
    accountName: input.accountName,
    erpCustomerId: input.erpCustomerId,
    erpCustomerName: input.erpCustomerName,
    currencyCode,
    currencyLabel,
    risk,
    riskLabel: riskLabel(risk),
    projectCount: projects.filter(project => project.kind === 'project').length,
    contractCount: contractViews.length,
    contractAmount,
    invoicedAmount,
    receivedAmount,
    outstandingAmount,
    overdueAmount,
    nextCollectionDate: futureDates[0] ?? '—',
    contracts: visibleContractViews,
    note: input.dataVisibility === 'not-visible'
      ? '当前企企人员的数据权限范围内没有可见的客户经营数据。'
      : unmixedCurrencies.length > 0
        ? `当前按 ${currencyCode} 原币口径统计，该客户另有 ${unmixedCurrencies.join('/')} 外币合同未跨币种混入；明细按每份 ${currencyCode} 合同逐行展示。`
        : '来自企企应收合同、项目合同追踪与收款计划；金额为合同原币口径，明细按每份合同逐行展示。',
  };
}
