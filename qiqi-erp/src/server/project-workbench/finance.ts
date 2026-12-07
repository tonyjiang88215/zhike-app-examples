import { createCurrentUserErp } from '../erp-api.js';
import { financialId, financialRow } from '../customer-financial-data.js';
import { forwardDate } from '../customer-forward.js';
import { amount, inputObject, owned, reader, rootProject, source, text, type ProjectRead } from './read.js';
import type { ProjectFinance, ProjectFinanceEntry } from '../../shared/project-workbench.js';

const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
const currency = { fieldName: 'currency', fields: ['code'] };
const parent = (fieldName: string) => ({ fieldName, fields: ['id', 'code', 'billStatus', 'businessDate', currency] });
const active = (field: string) => `${field}billStatus in :activeStatuses`;
function currencyCode(value: unknown): string { const code = text(financialRow(value).code, 10).toUpperCase().replace(/^RMB$/, 'CNY'); if (!/^[A-Z]{3}$/.test(code)) throw new Error('project_currency_missing'); return code; }
/** 各费用来源保留明细，避免分摊、报销和付款之间重复合计。 */
export async function readProjectFinance(input: unknown, sharedRead?: ProjectRead): Promise<ProjectFinance> {
  const r = inputObject(input, ['projectId']), projectId = financialId(r.projectId);
  const read = sharedRead ?? reader(await createCurrentUserErp()); await rootProject(read, projectId);
  const definitions = [
    { key: 'contract', type: 'ArContract', parent: '', field: 'originAmount', fields: ['code', 'name'], label: '合同含税金额' },
    { key: 'income', type: 'RevenueConfirmationItem', parent: 'revenueConfirmation', field: 'originAmountWithoutTax', fields: [], label: '收入确认（无税）' },
    { key: 'receipt', type: 'ReceiptItem', parent: 'receipt', field: 'originRcAmount', fields: [{ fieldName: 'rcCurrency', fields: ['code'] }], label: '登记回款' },
    { key: 'labor', type: 'TimesheetLine', parent: 'timesheet', field: 'workCost', fields: ['dateFrom', 'dateThru'], label: '生效工时成本' },
    { key: 'reimburse', type: 'ReimburseItem', parent: 'reimburse', field: 'originDeductedAmount', fields: [], label: '报销明细' },
    { key: 'corporate', type: 'CorporateReimburseItem', parent: 'corporateReimburse', field: 'originDeductedAmount', fields: [], label: '对公报销明细' },
    { key: 'payable', type: 'ApPaymentItem', parent: 'apPayment', field: 'originAmountWithoutTax', fields: [], label: '应付明细（无税）' },
    { key: 'allocation', type: 'AllocationItem', parent: 'allocation', field: 'originAmountWithoutTax', fields: [], label: '分摊明细（无税）' },
    { key: 'budget', type: 'BudgetPlan', parent: '', field: 'laborTotalAmount', fields: ['code', 'versionNo'], label: '人工预算' },
  ];
  const sources: ProjectFinance['sources'] = {};
  // 以三路为一批，给 Runner 身份与其他 capability 保留并发余量。
  for (let start = 0; start < definitions.length; start += 3) await Promise.all(definitions.slice(start, start + 3).map(async d => {
    sources[d.key] = await source(async () => {
      const rows = await read(
        d.type,
        ['id', 'projectId', d.field, ...(['labor', 'receipt'].includes(d.key) ? [] : [currency]), ...(d.parent ? [parent(d.parent)] : ['billStatus']), ...d.fields],
        `projectId = :projectId and ${active(d.parent ? `${d.parent}.` : '')}`,
        { projectId, activeStatuses: ACTIVE_STATUSES },
      );
      return rows.map(row => {
        owned(row, projectId);
        const document = d.parent ? financialRow(row[d.parent]) : row, id = financialId(row.id), documentId = financialId(document.id);
        if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(document.billStatus))) throw new Error('project_finance_status_invalid');
        const value = amount(row[d.field]); if (value === null) throw new Error('project_finance_amount_missing');
        const entry: ProjectFinanceEntry = { id, documentId, name: text(document.code, 160) || text(row.name, 300) || d.label, amount: value,
          currency: currencyCode(d.key === 'receipt' ? row.rcCurrency : row.currency ?? document.currency), date: forwardDate(d.key === 'labor' ? row.dateThru : document.businessDate) };
        if (d.key === 'budget') entry.name += ` · 版本 ${text(String(row.versionNo ?? '未提供'), 40)}`;
        return entry;
      });
    });
  }));
  return { projectId, readAt: new Date().toISOString(), sources };
}
