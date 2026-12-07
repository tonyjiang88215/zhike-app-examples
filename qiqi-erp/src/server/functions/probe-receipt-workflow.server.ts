import { createCurrentUserErp } from '../erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { CONTRACT_WORKFLOW_FIELDS, RECEIPT_WORKFLOW_FIELDS } from '../receipt-workflow.js';
import { workflowId } from '../receipt-workflow-subscription.js';

type Json = null | boolean | string | number | Json[] | { [key: string]: Json };

/** 有限字段只读探测，仍受当前成员企企权限约束；不读取或返回订阅凭据。 */
export default async function probeReceiptWorkflow(input: { receiptId?: string; contractId?: string }) {
  if (input.receiptId !== undefined) workflowId(input.receiptId);
  if (input.contractId !== undefined) workflowId(input.contractId);
  const erp = await createCurrentUserErp();
  const { list: receiptRows, total } = await queryErpList(erp, {
    objectType: 'Receipt',
    fields: RECEIPT_WORKFLOW_FIELDS,
    ...(input.receiptId ? { criteriaStr: 'id = :receiptId', variables: { receiptId: input.receiptId } } : {}),
    firstResult: 0,
    maxResult: 5,
  });
  if (!Array.isArray(receiptRows) || receiptRows.length > 5) throw new Error('receipt_probe_response_invalid');
  let contracts: unknown[] = [];
  if (input.contractId) {
    const { list: contractRows } = await queryErpList(erp, {
      objectType: 'ArContract',
      fields: CONTRACT_WORKFLOW_FIELDS,
      criteriaStr: 'id = :contractId',
      variables: { contractId: input.contractId },
      firstResult: 0,
      maxResult: 2,
      includeTotal: false,
    });
    if (!Array.isArray(contractRows) || contractRows.length > 2) throw new Error('receipt_probe_response_invalid');
    contracts = contractRows;
  }
  return { receipts: JSON.parse(JSON.stringify(receiptRows)) as Json[],
    receiptCount: Number.isSafeInteger(total) ? total : null,
    contracts: JSON.parse(JSON.stringify(contracts)) as Json[] };
}
