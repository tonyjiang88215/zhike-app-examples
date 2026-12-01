/** 报销单主表控制可见性，按其明细的精确 projectId 归集；不相加主表金额或分类关联视图。 */
export type ExpenseDetail = {
  id: string; documentId: string; documentCode: string; billTypeId: string | null; businessDate: string;
  status: string; statusLabel: string; bucket: 'effective' | 'pending' | 'excluded';
  categoryId: string; categoryName: string; currencyCode: string; amount: number; description: string;
};
export type ExpenseTotal = { currencyCode: string; effectiveAmount: number; pendingAmount: number };
export type ExpenseCategory = ExpenseTotal & { categoryId: string; categoryName: string; count: number };

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const STATUS: Record<string, string> = {
  draft: '草稿', submitting: '提交中', submitted: '已提交', approving: '审批中', effecting: '生效中',
  effective: '已生效', restarting: '退回中', restarted: '已退回', recalling: '撤回中', recalled: '已撤回',
  closing: '关闭中', closed: '已关闭', opening: '打开中', finishing: '结案中', finished: '已结案',
  aborting: '作废中', aborted: '已作废', excepted: '流程异常',
};
const EFFECTIVE = new Set(['BillStatus.effective', 'BillStatus.closed', 'BillStatus.finished']);
const PENDING = new Set(['BillStatus.submitting', 'BillStatus.submitted', 'BillStatus.approving', 'BillStatus.effecting']);
const fail = (): never => { throw new Error('project_cost_data_invalid'); };
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : fail();
}
function identity(value: unknown): string { return typeof value === 'string' && ID.test(value) ? value : fail(); }
function required(value: unknown): string {
  return typeof value === 'string' && value.trim() && value.length <= 512 ? value.trim() : fail();
}
function amount(value: unknown): number {
  // 缺失金额不是零：字段权限/接口合同异常不能被静默吃掉。
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
  const cents = Math.round(parsed * 100);
  if (!Number.isSafeInteger(cents)) fail();
  return cents / 100;
}
function date(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail();
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(value));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value ?? fail()).join('-');
}
function plus(a: number, b: number) {
  const cents = Math.round(a * 100) + Math.round(b * 100);
  if (!Number.isSafeInteger(cents)) fail();
  return cents / 100;
}

export function createProjectCostData(rows: readonly unknown[], projectId: string) {
  identity(projectId);
  const details: ExpenseDetail[] = [];
  const seenDocuments = new Set<string>();
  const seenItems = new Set<string>();
  for (const value of rows) {
    const document = object(value);
    const documentId = identity(document.id);
    if (seenDocuments.has(documentId)) fail();
    const items = document.reimburseItems;
    if (!Array.isArray(items)) return fail();
    seenDocuments.add(documentId);
    const status = required(document.billStatus);
    if (!STATUS[status.replace(/^BillStatus\./, '')] || !status.startsWith('BillStatus.')) fail();
    const bucket = EFFECTIVE.has(status) ? 'effective' as const : PENDING.has(status) ? 'pending' as const : 'excluded' as const;
    const currency = object(document.currency);
    const currencyCode = currency.code === 'RMB' ? 'CNY' : required(currency.code).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currencyCode)) throw new Error('project_cost_currency_invalid');
    let matched = false;
    for (const value of items) {
      const item = object(value);
      if (item.projectId !== projectId) continue;
      matched = true;
      const id = identity(item.id);
      if (seenItems.has(id) || item.reimburseId !== documentId) fail();
      seenItems.add(id);
      if (details.length >= 2000) throw new Error('project_cost_limit_exceeded');
      const cost = item.costId == null ? null : object(item.cost);
      const categoryId = cost ? identity(item.costId) : 'uncategorized';
      if (cost && cost.id !== categoryId) fail();
      const description = item.description;
      if (description != null && (typeof description !== 'string' || description.length > 4096)) fail();
      details.push({ id, documentId, documentCode: required(document.code),
        billTypeId: document.billTypeId == null ? null : identity(document.billTypeId), businessDate: date(document.businessDate),
        status, statusLabel: STATUS[status.slice('BillStatus.'.length)]!, bucket,
        categoryId, categoryName: cost ? required(cost.name) : '未分类', currencyCode,
        amount: amount(item.originAmount), description: typeof description === 'string' ? description.slice(0,512) : '' });
    }
    if (!matched) throw new Error('project_cost_scope_mismatch');
  }
  const totals = new Map<string, ExpenseTotal>();
  const categories = new Map<string, ExpenseCategory>();
  for (const detail of details) {
    if (detail.bucket === 'excluded') continue;
    const total = totals.get(detail.currencyCode) ?? { currencyCode: detail.currencyCode, effectiveAmount: 0, pendingAmount: 0 };
    const key = `${detail.categoryId}:${detail.currencyCode}`;
    const category = categories.get(key) ?? { ...total, effectiveAmount: 0, pendingAmount: 0,
      categoryId: detail.categoryId, categoryName: detail.categoryName, count: 0 };
    if (category.categoryName !== detail.categoryName) fail();
    const field = detail.bucket === 'effective' ? 'effectiveAmount' : 'pendingAmount';
    total[field] = plus(total[field], detail.amount);
    category[field] = plus(category[field], detail.amount);
    category.count += 1;
    totals.set(detail.currencyCode, total);
    categories.set(key, category);
  }
  return { totals: [...totals.values()].sort((a,b) => a.currencyCode.localeCompare(b.currencyCode)),
    categories: [...categories.values()].sort((a,b) => a.categoryName.localeCompare(b.categoryName, 'zh-CN') || a.currencyCode.localeCompare(b.currencyCode)),
    details: details.sort((a,b) => b.businessDate.localeCompare(a.businessDate) || a.documentCode.localeCompare(b.documentCode) || a.id.localeCompare(b.id)),
    documentCount: seenDocuments.size, excludedCount: details.filter(detail => detail.bucket === 'excluded').length };
}
