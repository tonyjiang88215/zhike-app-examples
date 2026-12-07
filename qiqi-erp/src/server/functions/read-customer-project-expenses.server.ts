import { readCustomerBusinessView } from '../business-view.js';
import { createCurrentUserErp } from '../erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { createProjectCostData } from '../project-cost-data.js';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const PAGE_SIZE = 100;
const FIELDS = ['id', 'code', 'billTypeId', 'billStatus', 'businessDate',
  { fieldName: 'currency', fields: ['id', 'code', 'name'] },
  { fieldName: 'reimburseItems', fields: ['id', 'projectId', 'costId', 'reimburseId', 'originAmount', 'description',
    { fieldName: 'cost', fields: ['id', 'code', 'name'] }] }];

/** 关联项目的可见报销只是投入来源，不分摊为客户成本，也不能据此计算客户利润。 */
export default async function readCustomerProjectExpenses(input: { object: string; recordId: string }) {
  if (input.object !== 'accounts') throw new TypeError('business_view_object_unsupported');
  if (typeof input.recordId !== 'string' || !ID.test(input.recordId)) throw new TypeError('record_id_invalid');
  // 每次重验 CRM 权限、客户映射与当前企企人员的合同范围；项目 ID 不由客户端提供。
  const customer = await readCustomerBusinessView(input.recordId);
  if (customer.recordId !== input.recordId) throw new Error('customer_cost_scope_invalid');
  const asOf = new Date().toISOString();
  const refs = new Map<string, { id: string; name: string | null; code: string | null; billTypeId: string | null }>();
  for (const contract of customer.contracts) {
    if (!contract.projectId) continue;
    if (!ID.test(contract.projectId)) throw new Error('customer_cost_scope_invalid');
    const previous = refs.get(contract.projectId);
    refs.set(contract.projectId, { id: contract.projectId,
      name: previous?.name || contract.projectName?.trim() || null,
      code: previous?.code || contract.projectCode?.trim() || null,
      billTypeId: previous?.billTypeId ?? contract.projectBillTypeId ?? null });
  }
  const projects: Array<{ id: string; label: string | null; billTypeId: string | null;
    totals: ReturnType<typeof createProjectCostData>['totals'];
    categories: ReturnType<typeof createProjectCostData>['categories']; documentCount: number; excludedCount: number }> = [];
  const base = { recordId: input.recordId, asOf, coverage: 'project-reimbursements-only' as const };
  if (customer.dataVisibility === 'not-visible') return { ...base, status: 'not-visible' as const, projects };
  if (refs.size > 20) throw new Error('customer_cost_project_limit_exceeded');
  if (!refs.size) return { ...base, status: 'ready' as const, projects };
  const request = await createCurrentUserErp();
  let pageCount = 0, detailCount = 0;
  for (const project of refs.values()) {
    const rows: unknown[] = [];
    let total: number | undefined;
    while (true) {
      if (++pageCount > 30) throw new Error('customer_cost_page_limit_exceeded');
      const { list, total: count } = await queryErpList(request, {
        objectType: 'Reimburse',
        fields: FIELDS,
        criteriaStr: 'reimburseItems.projectId = :projectId',
        variables: { projectId: project.id },
        firstResult: rows.length,
        maxResult: PAGE_SIZE,
      });
      if (!Array.isArray(list) || list.length > PAGE_SIZE || !Number.isSafeInteger(count) || Number(count) < 0
        || (total !== undefined && total !== count)) throw new Error('customer_cost_page_invalid');
      total = Number(count);
      if (total > 500) throw new Error('customer_cost_limit_exceeded');
      rows.push(...list);
      if (rows.length > total || (list.length < PAGE_SIZE && rows.length !== total)) throw new Error('customer_cost_page_invalid');
      if (rows.length === total) break;
    }
    const result = createProjectCostData(rows, project.id);
    detailCount += result.details.length;
    if (detailCount > 2000) throw new Error('customer_cost_limit_exceeded');
    projects.push({ id: project.id, label: project.name || project.code,
      billTypeId: project.billTypeId, totals: result.totals, categories: result.categories,
      documentCount: result.documentCount, excludedCount: result.excludedCount });
  }
  console.warn('qiqi_customer_project_expenses_ready', { recordId: input.recordId,
    projectCount: projects.length, documentCount: projects.reduce((count, p) => count + p.documentCount, 0) });
  return { ...base, status: 'ready' as const, projects };
}
