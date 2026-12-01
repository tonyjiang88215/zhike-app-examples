import { createCurrentUserErp } from '../erp-api.js';
import { CONTRACT_WORKFLOW_FIELDS, RECEIPT_WORKFLOW_FIELDS } from '../receipt-workflow.js';
import { workflowId } from '../receipt-workflow-subscription.js';

type Json = null | boolean | string | number | Json[] | { [key: string]: Json };

/** 有限字段只读探测，仍受当前成员企企权限约束；不读取或返回订阅凭据。 */
export default async function probeReceiptWorkflow(input: { receiptId?: string; contractId?: string }) {
  if (input.receiptId !== undefined) workflowId(input.receiptId);
  if (input.contractId !== undefined) workflowId(input.contractId);
  const erp = await createCurrentUserErp();
  const receipts = await erp('/v2/list', { objectType: 'Receipt', fields: RECEIPT_WORKFLOW_FIELDS,
    ...(input.receiptId ? { criteriaStr: `id = '${input.receiptId}'` } : {}), firstResult: 0, maxResult: 5, page: true });
  const result = receipts as { data?: { list?: unknown; page?: { count?: unknown } } };
  if (!Array.isArray(result.data?.list) || result.data.list.length > 5) throw new Error('receipt_probe_response_invalid');
  let contracts: unknown[] = [];
  if (input.contractId) {
    const contract = await erp('/v2/list', { objectType: 'ArContract', fields: CONTRACT_WORKFLOW_FIELDS,
      criteriaStr: `id = '${input.contractId}'`, firstResult: 0, maxResult: 2, page: true }) as { data?: { list?: unknown } };
    if (!Array.isArray(contract.data?.list) || contract.data.list.length > 2) throw new Error('receipt_probe_response_invalid');
    contracts = contract.data.list;
  }
  return { receipts: JSON.parse(JSON.stringify(result.data.list)) as Json[],
    receiptCount: typeof result.data.page?.count === 'number' ? result.data.page.count : null,
    contracts: JSON.parse(JSON.stringify(contracts)) as Json[] };
}
