import { forwardDate } from './customer-forward.js';
/** 客户全貌与项目投入采用不同归属维度；任何缺失来源均不得转换为零。 */
export type FinancialSource = { status: 'ready'; rows: Record<string, unknown>[] } | { status: 'unavailable'; code: string };
export type FinancialSources = Record<string, FinancialSource>;
export type CurrencyAmounts = { currencyCode: string; income: number; invoice: number; receipt: number; ledgerNet: number | null };
export type ProjectFinancial = {
  id: string; label: string; billTypeId: string | null; direct: boolean; shared: boolean; ownershipUnknown: boolean;
  customerCount: number; progress: number | null; currencies: Array<{ currencyCode: string; income: number;
    reimburse: number; payable: number; corporate: number; allocation: number; labor: number; hours: number;
    investment: number; laborUnpriced: boolean; }>; budgets: Array<{ id: string; code: string; currencyCode: string;
    expense: number; labor: number; material: number; income: number; version: string; modelId: string; periodId: string;
    controlled: boolean; profitFormula: string | null }>;
};
export type ReceiptDetail = { id: string; projectId: string | null; contractId: string | null; planId: string | null; amount: number; currencyCode: string; documentId: string; code: string; billTypeId: string | null; date: string | null };
export type FinancialDetail = {
  /** 完整财务/资源快照的原捕获时间，命中不续期。 */
  cacheInfo?: import('./customer-business-cache.js').CustomerCacheInfo;
  /** 同次当前人员获权合同快照，四页不得混用刷新前摘要。 */
  businessSnapshot?: import('./business-data.js').CustomerBusinessView;
  receiptItems?: ReceiptDetail[];
  recordId: string; asOf: string; status: 'ready' | 'not-visible';
  forward?: import('./customer-forward.js').CustomerForward;
  currencies: CurrencyAmounts[]; projects: ProjectFinancial[]; sources: Record<string, { status: 'ready'; count: number } | { status: 'unavailable'; code: string }>;
  /** 生效合同标的的原币无税预计收入；未读取时为null，不与收入确认或收款混用。 */
  contractAmounts?: Array<{contractId:string;projectId:string|null;currencyCode:string;grossAmount:number;netAmount:number}>|null;
  costComplete: false; sharedCount: number; unassignedIncomeCount: number; notes: string[] };
const ID = /^[A-Za-z0-9_-]{1,100}$/;
export function financialRow(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('customer_financial_data_invalid');
  return v as Record<string, unknown>;
}
export function financialId(v: unknown): string {
  if (typeof v !== 'string' || !ID.test(v)) throw new Error('customer_financial_id_invalid'); return v;
}
function optionalId(v: unknown) { return v == null || v === '' ? null : financialId(v); }
function text(v: unknown) { return typeof v === 'string' ? v.trim().slice(0, 300) : ''; }
export function financialAmount(v: unknown) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
  if (!Number.isFinite(n) || !Number.isSafeInteger(Math.round(n * 100))) throw new Error('customer_financial_amount_missing');
  return Math.round(n * 100) / 100;
}
function add(a: number, b: number) { return financialAmount((Math.round(a * 100) + Math.round(b * 100)) / 100); }
function nested(r: Record<string, unknown>, name: string) { return financialRow(r[name]); }
function currency(r: Record<string, unknown>, parent?: string) {
  const c = financialRow(r.currency ?? (parent ? nested(r, parent).currency : undefined));
  const code = text(c.code).toUpperCase().replace(/^RMB$/, 'CNY');
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('customer_financial_currency_missing'); return code;
}
function rows(s: FinancialSources, key: string) { return s[key]?.status === 'ready' ? s[key].rows : []; }
function guardParent(r: Record<string, unknown>, parent: string) {
  const p = nested(r, parent); financialId(p.id);
  if (!['BillStatus.effective', 'BillStatus.closed'].includes(text(p.billStatus))) throw new Error('customer_financial_status_invalid');
  return p;
}

export function buildFinancialDetail(input: { recordId: string; customerId: string; sources: FinancialSources; asOf: string }): FinancialDetail {
  const { sources: s, customerId } = input; financialId(customerId);
  const summaries = new Map<string, CurrencyAmounts>();
  const summary = (c: string) => { let x = summaries.get(c); if (!x) { x = { currencyCode: c, income: 0, invoice: 0, receipt: 0, ledgerNet: null }; summaries.set(c, x); } return x; };
  let unassignedIncomeCount = 0;
  for (const [key, parent, field, amountField] of [
    ['income', 'revenueConfirmation', 'income', 'originAmountWithoutTax'],
    ['invoice', 'invoice', 'invoice', 'originAmount'], ['receipt', 'receipt', 'receipt', 'originRcAmount'],
  ] as const) for (const r of rows(s, key)) {
    const p = guardParent(r, parent);
    const actual = key === 'receipt' ? optionalId(p.transObjectId) : optionalId(p.customerId);
    if (actual !== customerId) throw new Error('customer_financial_scope_mismatch');
    const c = key === 'receipt' ? currency({ currency: r.rcCurrency }) : currency(r, parent);
    const x = summary(c); x[field] = add(x[field], financialAmount(r[amountField]));
    if (key === 'income' && !optionalId(r.projectId)) unassignedIncomeCount++;
  }
  for (const r of rows(s, 'ledger')) {
    if (optionalId(r.objectId) !== customerId) throw new Error('customer_financial_scope_mismatch');
    const x = summary(currency(r)); x.ledgerNet = add(x.ledgerNet ?? 0, add(financialAmount(r.originArAmount), -financialAmount(r.originAredAmount)));
  }
  const projects = new Map<string, ProjectFinancial>();
  for (const r of rows(s, 'projects')) {
    const id = financialId(r.id), direct = optionalId(r.customerId) === customerId;
    projects.set(id, { id, label: text(r.name) || text(r.code) || id, billTypeId: optionalId(r.billTypeId), direct,
      shared: false, ownershipUnknown: false, customerCount: 0,
      progress: typeof r.progressRate === 'number' && r.progressRate >= 0 && r.progressRate <= 1 ? r.progressRate : null,
      currencies: [], budgets: [] });
  }
  const customers = new Map<string, Set<string>>();
  for (const r of rows(s, 'projectContracts')) {
    const id = optionalId(r.projectId); if (!id) continue; if (!projects.has(id)) throw new Error('customer_financial_project_scope_invalid');
    if (!['BillStatus.effective', 'BillStatus.closed'].includes(text(r.billStatus))) throw new Error('customer_financial_status_invalid');
    const cust = optionalId(r.customerId); if (!cust) { projects.get(id)!.ownershipUnknown = true; continue; }
    const set = customers.get(id) ?? new Set(); set.add(cust); customers.set(id, set);
  }
  for (const r of rows(s, 'projectIncome')) {
    const id = optionalId(r.projectId); if (!id || !projects.has(id)) throw new Error('customer_financial_project_scope_invalid');
    const p = guardParent(r, 'revenueConfirmation'), cust = optionalId(p.customerId);
    if (cust) { const set = customers.get(id) ?? new Set(); set.add(cust); customers.set(id, set); }
    else projects.get(id)!.ownershipUnknown = true;
  }
  for (const r of rows(s, 'projects')) {
    const p = projects.get(financialId(r.id))!, owner = optionalId(r.customerId);
    const set = customers.get(p.id) ?? new Set<string>(); if (owner) set.add(owner);
    p.customerCount = set.size; p.shared = [...set].some(id => id !== customerId);
    p.ownershipUnknown ||= !set.size || s.projectContracts?.status !== 'ready' || s.projectIncome?.status !== 'ready';
  }
  const projectCurrency = (id: string, c: string) => {
    const p = projects.get(id); if (!p) throw new Error('customer_financial_project_scope_invalid');
    let x = p.currencies.find(x => x.currencyCode === c);
    if (!x) { x = { currencyCode: c, income: 0, reimburse: 0, payable: 0, corporate: 0, allocation: 0, labor: 0, hours: 0, investment: 0, laborUnpriced: false }; p.currencies.push(x); } return x;
  };
  for (const r of rows(s, 'projectIncome')) {
    const id = financialId(r.projectId), x = projectCurrency(id, currency(r, 'revenueConfirmation'));
    x.income = add(x.income, financialAmount(r.originAmountWithoutTax));
  }
  const directCosts = new Map<string, { projectId: string; currency: string; field: 'reimburse' | 'payable' | 'corporate'; amount: number }>();
  for (const [key, parent, objectType, field, amountField] of [
    ['reimburse', 'reimburse', 'ReimburseItem', 'reimburse', 'originDeductedAmount'],
    ['payable', 'apPayment', 'ApPaymentItem', 'payable', 'originAmountWithoutTax'],
    ['corporate', 'corporateReimburse', 'CorporateReimburseItem', 'corporate', 'originDeductedAmount'],
  ] as const) for (const r of rows(s, key)) {
    guardParent(r, parent); const id = financialId(r.projectId), c = currency(r, parent), amount = financialAmount(r[amountField]);
    const sourceKey = `${objectType}:${financialId(r.id)}`; if (directCosts.has(sourceKey)) throw new Error('customer_financial_duplicate_item');
    directCosts.set(sourceKey, { projectId: id, currency: c, field, amount });
    const x = projectCurrency(id, c); x[field] = add(x[field], amount);
  }
  const seenAllocations = new Set<string>();
  for (const r of [...rows(s, 'allocation'), ...rows(s, 'allocationOut')]) {
    const id = financialId(r.id); if (seenAllocations.has(id)) continue; seenAllocations.add(id);
    guardParent(r, 'allocation'); const c = currency(r, 'allocation'), amount = financialAmount(r.originAmountWithoutTax);
    const source = directCosts.get(`${text(r.srcItemObjectType)}:${optionalId(r.srcItemObjectId)}`);
    const target = optionalId(r.projectId);
    if (source) {
      if (source.currency !== c) throw new Error('customer_financial_allocation_currency_invalid');
      // 先从原始投入扣除，再计入目的项目；同项目分摊自然抵消，不双算。
      const x = projectCurrency(source.projectId, c); x[source.field] = add(x[source.field], -amount);
    }
    if (target && projects.has(target)) { const x = projectCurrency(target, c); x.allocation = add(x.allocation, amount); }
    else if (!source) throw new Error('customer_financial_allocation_scope_invalid');
  }
  for (const r of rows(s, 'labor')) {
    guardParent(r, 'timesheet'); const x = projectCurrency(financialId(r.projectId), currency(r, 'timesheet'));
    const hours = financialAmount(r.hours), cost = financialAmount(r.workCost);
    x.hours = add(x.hours, hours); x.labor = add(x.labor, cost); x.laborUnpriced ||= hours > 0 && cost === 0;
  }
  for (const p of projects.values()) for (const c of p.currencies) c.investment = [c.reimburse, c.payable, c.corporate, c.allocation, c.labor].reduce(add, 0);
  for (const r of rows(s, 'budget')) {
    const p = projects.get(financialId(r.projectId)); if (!p) throw new Error('customer_financial_project_scope_invalid');
    const model = rows(s, 'budgetModels').find(m => m.id === r.modelId);
    p.budgets.push({ id: financialId(r.id), code: text(r.code), currencyCode: currency(r), expense: financialAmount(r.expenseTotalAmount),
      labor: financialAmount(r.laborTotalAmount), material: financialAmount(r.materialTotalAmount), income: financialAmount(r.incomeTotalAmount),
      version: text(r.versionNo), modelId: financialId(r.modelId), periodId: financialId(r.periodCycleTimeId), controlled: r.isControlled === true,
      profitFormula: model ? text(model.profitFormulaText) || text(model.profitEvalFormula) || null : null });
  }
  const contractAmounts=s.contractIncome?.status==='ready'?rows(s,'contractIncome').map(r=>{
    const contract=guardParent(r,'arContract');
    if(optionalId(contract.customerId)!==customerId)throw new Error('customer_financial_scope_mismatch');
    const projectId=optionalId(r.projectId);
    if(projectId&&!projects.has(projectId))throw new Error('customer_financial_project_scope_invalid');
    return {contractId:financialId(contract.id),projectId,currencyCode:currency(r,'arContract'),
      grossAmount:financialAmount(r.originAmount),netAmount:financialAmount(r.originAmountWithoutTax)};
  }):null;
  const statuses = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.status === 'ready' ? { status: 'ready' as const, count: v.rows.length } : v]));
  return { recordId: input.recordId, asOf: input.asOf, status: 'ready', currencies: [...summaries.values()], projects: [...projects.values()], sources: statuses,
    receiptItems: rows(s,'receipt').map(r => { const parent=guardParent(r,'receipt'); const raw=r.arContractId??(r.arContract?financialRow(r.arContract).id:null); const other=r.contractId??(r.contract?financialRow(r.contract).id:null); if(raw&&other&&raw!==other)throw new Error('customer_financial_receipt_contract_mismatch'); return {id:financialId(r.id),projectId:optionalId(r.projectId),contractId:optionalId(raw??other),planId:optionalId(r.contractSettlementItemId),amount:financialAmount(r.originRcAmount),currencyCode:currency({currency:r.rcCurrency}),documentId:financialId(parent.id),code:text(parent.code)||financialId(parent.id),billTypeId:optionalId(parent.billTypeId),date:forwardDate(parent.businessDate)}; }),
    contractAmounts, costComplete: false, sharedCount: [...projects.values()].filter(p => p.shared || p.ownershipUnknown).length, unassignedIncomeCount,
    notes: ['客户收入/开票/实收按客户归属，项目投入按明细归属；全部期间、当前人员可见、生效及关闭单据。',
      '已归集投入包含系统工时成本；薪资应付、材料核算与完整客户分摊尚未证明覆盖，不等同客户完整成本。',
      '共享项目只列项目事实，不按合同占比自行分摊；预算剩余不等于预计剩余交付成本。'] };
}
