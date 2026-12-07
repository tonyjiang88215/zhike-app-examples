import { readCustomerBusinessContext } from '../business-view.js';
import { buildFinancialDetail, financialId, financialRow, type FinancialSource, type FinancialSources, type FinancialDetail } from '../customer-financial-data.js';
import { readCustomerForward } from '../customer-forward-read.js';
import { queryQiqiErpList as queryErpList, type QiqiErpFieldSpec as ErpFieldSpec } from '@77-zhike/app-sdk/server';

const PAGE_SIZE = 100, MAX_ROWS = 1000;
const currency = { fieldName: 'currency', fields: ['id', 'code', 'name'] };
const parent = (fieldName: string, extras: string[] = []) => ({ fieldName, fields: ['id', 'billStatus', ...extras, currency] });
const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
const safeError = (e: unknown) => e instanceof Error && /^[a-z0-9_]{1,100}$/.test(e.message) ? e.message : 'customer_financial_source_unavailable';

/** 直接以当前自然人在企企可见的 ERP 客户主键实时建立财务范围，不依赖任何 CRM 对象或跨天旧缓存。 */
export default async function readCustomerFinancialDetail(input: { object?: string; recordId: string; forceRefresh?: boolean }): Promise<FinancialDetail> {
  if (input.object !== undefined && input.object !== 'erp_customer') throw new TypeError('business_view_object_unsupported');
  financialId(input.recordId);
  if (input.forceRefresh !== undefined && typeof input.forceRefresh !== 'boolean') throw new TypeError('force_refresh_invalid');
  return loadCustomerFinancialDetail(input);
}

async function loadCustomerFinancialDetail(input: { object?: string; recordId: string }): Promise<FinancialDetail> {
  financialId(input.recordId);
  const { business: customer, erp: request } = await readCustomerBusinessContext(input.recordId);
  const asOf = new Date().toISOString();
  if (customer.recordId !== input.recordId) throw new Error('customer_financial_scope_mismatch');
  if (customer.dataVisibility === 'not-visible') {
    return {
      recordId: input.recordId,
      asOf,
      status: 'not-visible',
      currencies: [],
      projects: [],
      sources: {},
      costComplete: false,
      sharedCount: 0,
      unassignedIncomeCount: 0,
      notes: [],
      businessSnapshot: customer,
    };
  }
  const customerId = financialId(customer.erpCustomerId);
  let pageCount = 0;
  async function read(objectType: string, fields: readonly ErpFieldSpec[], criteriaStr: string, variables: Record<string, unknown> = {}) {
    const pageSize = objectType === 'WorkCalendarItem' ? 250 : PAGE_SIZE;
    const all: Record<string, unknown>[] = [], seen = new Set<string>();
    let total: number | undefined;
    while (true) {
      if (++pageCount > 40) throw new Error('customer_financial_page_limit_exceeded');
      const { list, total: count } = await queryErpList(request, {
        objectType,
        fields,
        criteriaStr,
        variables,
        firstResult: all.length,
        maxResult: pageSize,
      });
      if (!Array.isArray(list) || list.length > pageSize || !Number.isSafeInteger(count) || Number(count) < 0
        || (total !== undefined && total !== count)) throw new Error('customer_financial_page_invalid');
      total = Number(count);
      if (total > MAX_ROWS) throw new Error('customer_financial_limit_exceeded');
      for (const value of list) {
        const row = financialRow(value), id = financialId(row.id);
        if (seen.has(id)) throw new Error('customer_financial_duplicate_item');
        seen.add(id);
        all.push(row);
      }
      if (all.length > total || (list.length < pageSize && all.length !== total)) throw new Error('customer_financial_page_invalid');
      if (all.length === total) return all;
    }
  }
  const sources: FinancialSources = {};
  async function source(key: string, type: string, fields: readonly ErpFieldSpec[], criteria: string, variables: Record<string, unknown> = {}): Promise<FinancialSource> {
    if ((key === 'forward_stages' || key === 'forward_laborProfiles') && sources.projects?.status === 'ready') return sources[key] = sources.projects;
    if (key === 'forward_laborActual' && sources.labor?.status === 'ready') return sources[key] = sources.labor;
    try {
      return sources[key] = { status: 'ready', rows: await read(type, fields, criteria, variables) };
    } catch (e) {
      const code = safeError(e);
      console.warn('qiqi_customer_financial_source_unavailable', { key, objectType: type, code });
      return sources[key] = { status: 'unavailable', code };
    }
  }
  const direct = await source('directProjects', 'Project', ['id', 'customerId', 'parentId'], 'customerId = :customerId', { customerId });
  if (direct.status !== 'ready') throw new Error('customer_financial_project_range_unavailable');
  if (direct.rows.some(r => r.customerId !== customerId)) throw new Error('customer_financial_scope_mismatch');
  const subjectCriteria = 'arContract.customerId = :customerId and arContract.billStatus in :activeStatuses';
  const subjectVars = { customerId, activeStatuses: ACTIVE_STATUSES };
  let subjects: FinancialSource;
  if (customer.contracts.length) {
    const projected = await source('contractIncome', 'ArContractSubjectMatterItem',
      ['id', 'projectId', 'originAmount', 'originAmountWithoutTax', parent('arContract', ['customerId'])], subjectCriteria, subjectVars);
    subjects = projected.status === 'ready'
      ? (sources.customerSubjects = projected)
      : await source('customerSubjects', 'ArContractSubjectMatterItem', ['id', 'projectId', parent('arContract', ['customerId'])], subjectCriteria, subjectVars);
  } else {
    sources.contractIncome = { status: 'ready', rows: [] };
    subjects = await source('customerSubjects', 'ArContractSubjectMatterItem', ['id', 'projectId', parent('arContract', ['customerId'])], subjectCriteria, subjectVars);
  }
  if (subjects.status !== 'ready') throw new Error('customer_financial_project_range_unavailable');
  const allProjectIds = [...new Set([
    ...direct.rows.map(r => financialId(r.id)),
    ...subjects.rows.filter(r => r.projectId != null).map(r => financialId(r.projectId)),
    ...customer.contracts.filter(c => c.projectId).map(c => financialId(c.projectId)),
  ])];
  const MAX_CUSTOMER_PROJECTS = 100;
  const projectIdsTruncated = allProjectIds.length > MAX_CUSTOMER_PROJECTS;
  const projectIds = allProjectIds.slice(0, MAX_CUSTOMER_PROJECTS);
  for (const r of subjects.rows) if (financialRow(r.arContract).customerId !== customerId) throw new Error('customer_financial_scope_mismatch');
  const fields = ['id', 'projectId', currency];
  await Promise.all([
    source('income', 'RevenueConfirmationItem', [...fields, 'contractId', 'originAmountWithoutTax', 'originAmount', parent('revenueConfirmation', ['customerId'])],
      'revenueConfirmation.customerId = :customerId and revenueConfirmation.billStatus in :activeStatuses', { customerId, activeStatuses: ACTIVE_STATUSES }),
    source('invoice', 'InvoiceItem', [...fields, 'contractId', 'originAmount', parent('invoice', ['customerId'])], 'invoice.customerId = :customerId and invoice.billStatus in :activeStatuses', { customerId, activeStatuses: ACTIVE_STATUSES }),
    source('receipt', 'ReceiptItem', ['id', 'projectId', 'contractId', { fieldName: 'contract', fields: ['id'] }, 'arContractId', { fieldName: 'arContract', fields: ['id'] }, 'contractSettlementItemId', 'originRcAmount', { fieldName: 'rcCurrency', fields: ['id', 'code', 'name'] }, parent('receipt', ['transObjectId', 'code', 'billTypeId', 'businessDate'])],
      'receipt.transObjectCustomer.id = :customerId and receipt.billStatus in :activeStatuses', { customerId, activeStatuses: ACTIVE_STATUSES }),
    source('ledger', 'ArItem', ['id', 'objectId', 'originArAmount', 'originAredAmount', currency], 'objectCustomer.id = :customerId', { customerId }),
  ]);
  if (projectIds.length) {
    const projectVars = { projectIds, activeStatuses: ACTIVE_STATUSES };
    await Promise.all([
      source('projects', 'Project', ['id', 'code', 'name', 'billTypeId', 'customerId', 'parentId', 'progressRate', 'stagesCount', 'projectOrgId', 'convRateD2h', 'workCalendarId', 'membersCount',
        { fieldName: 'stages', fields: ['id', 'code', 'name', 'projectId', 'planStartDate', 'planEndDate', 'startDate', 'endDate', 'statusId'] },
        { fieldName: 'members', fields: ['id', 'projectId', 'projectStageId', 'userId', { fieldName: 'user', fields: ['id'] }, 'rankId', { fieldName: 'rank', fields: ['id'] }, 'projectRoleId'] }], 'id in :projectIds', { projectIds }),
      source('projectContracts', 'ArContract', ['id', 'projectId', 'customerId', 'billStatus'], 'projectId in :projectIds and billStatus in :activeStatuses', projectVars),
      source('projectIncome', 'RevenueConfirmationItem', [...fields, 'originAmountWithoutTax', parent('revenueConfirmation', ['customerId'])], 'projectId in :projectIds and revenueConfirmation.billStatus in :activeStatuses', projectVars),
    ]);
    if (sources.projects?.status !== 'ready' || sources.projects.rows.length !== projectIds.length
      || sources.projects.rows.some(r => !projectIds.includes(financialId(r.id)))) throw new Error('customer_financial_project_range_unavailable');
    await Promise.all([
      source('reimburse', 'ReimburseItem', [...fields, 'originDeductedAmount', parent('reimburse')], 'projectId in :projectIds and reimburse.billStatus in :activeStatuses', projectVars),
      source('payable', 'ApPaymentItem', [...fields, 'originAmountWithoutTax', parent('apPayment')], 'projectId in :projectIds and apPayment.billStatus in :activeStatuses', projectVars),
      source('corporate', 'CorporateReimburseItem', [...fields, 'originDeductedAmount', parent('corporateReimburse')], 'projectId in :projectIds and corporateReimburse.billStatus in :activeStatuses', projectVars),
    ]);
    const allocationFields = [...fields, 'customerId', 'srcItemObjectType', 'srcItemObjectId', 'originAmountWithoutTax', parent('allocation')];
    await Promise.all([
      source('allocation', 'AllocationItem', allocationFields, 'projectId in :projectIds and allocation.billStatus in :activeStatuses', projectVars),
      source('labor', 'TimesheetLine', ['id', 'projectId', 'projectTaskId', 'indvRoleId', { fieldName: 'indvRoleUser', fields: ['id'] }, 'indvRoleTypeId', { fieldName: 'indvRoleType', fields: ['id'] }, 'rankId', { fieldName: 'rank', fields: ['id'] }, 'projectRoleId', 'dateFrom', 'dateThru', 'hours', 'days', 'costRate', 'workCost', parent('timesheet', ['costRateTypeId', 'code', 'billTypeId'])], 'projectId in :projectIds and timesheet.billStatus in :activeStatuses', projectVars),
      source('budget', 'BudgetPlan', ['id', 'code', 'projectId', 'modelId', 'periodCycleTimeId', 'isControlled', 'versionNo', 'expenseTotalAmount', 'laborTotalAmount',
        'materialTotalAmount', 'incomeTotalAmount', currency], 'projectId in :projectIds and billStatus in :activeStatuses', projectVars),
    ]);
    const originalItems = ['reimburse', 'payable', 'corporate'].flatMap(k => sources[k]?.status === 'ready' ? sources[k].rows.map(r => financialId(r.id)) : []);
    if (originalItems.length > 300) throw new Error('customer_financial_allocation_range_limit');
    if (originalItems.length) await source('allocationOut', 'AllocationItem', allocationFields, 'srcItemObjectId in :itemIds and allocation.billStatus in :activeStatuses', { itemIds: originalItems, activeStatuses: ACTIVE_STATUSES });
    else sources.allocationOut = { status: 'ready', rows: [] };
    if (sources.budget?.status === 'ready') {
      const ids = [...new Set(sources.budget.rows.map(r => financialId(r.modelId)))];
      if (ids.length) await source('budgetModels', 'BudgetModel', ['id', 'profitFormulaText', 'profitEvalFormula'], 'id in :modelIds', { modelIds: ids });
      else sources.budgetModels = { status: 'ready', rows: [] };
    }
  } else {
    for (const k of ['projects', 'projectContracts', 'projectIncome', 'reimburse', 'payable', 'corporate', 'allocation', 'allocationOut', 'labor', 'budget', 'budgetModels']) {
      sources[k] = { status: 'ready', rows: [] };
    }
  }
  const result = buildFinancialDetail({ recordId: input.recordId, customerId, sources, asOf });
  if (projectIdsTruncated) {
    result.notes.push(`该客户关联项目共 ${allProjectIds.length} 个，超过单次穿透展示上限，本次优先展示前 ${MAX_CUSTOMER_PROJECTS} 个项目的财务明细。`);
  }
  result.businessSnapshot = customer;
  result.forward = await readCustomerForward(customer, result.projects, source);
  console.warn('qiqi_customer_financial_detail_ready', {
    recordId: input.recordId,
    projectCount: result.projects.length,
    sharedCount: result.sharedCount,
    unavailableCount: Object.values(result.sources).filter(s => s.status !== 'ready').length,
    pageCount,
  });
  return result;
}
