import { createWorkspaceMemberErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { connectionContext } from './erp-context.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';
import { findCustomerSet } from './customer-mapping.js';
import { getMember, getRecord, lookupLink, OpenApiDataError } from './zhike-open-api.js';
import { workflowId } from './receipt-workflow-subscription.js';

export const RECEIPT_WORKFLOW_FIELDS = ['id', 'code', 'billStatus', 'settleObjectType', 'settleObjectId', 'contractId', 'originAmount',
  { fieldName: 'currency', fields: ['id', 'code', 'name'] },
  { fieldName: 'receiptItems', fields: ['id', 'contractId', 'originAmount'] }];
export const CONTRACT_WORKFLOW_FIELDS = ['id', 'code', 'name', 'billStatus', 'customerId', 'originAmount',
  'originReceiptAmount', { fieldName: 'currency', fields: ['id', 'code', 'name'] }];

function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('receipt_workflow_response_invalid');
  return value as Record<string, unknown>;
}
function cents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('receipt_workflow_amount_invalid');
  const amount = Math.round(value * 100);
  if (!Number.isSafeInteger(amount) || Math.abs(value * 100 - amount) > 0.00001) {
    throw new Error('receipt_workflow_amount_invalid');
  }
  return amount;
}
function currency(value: unknown) {
  const item = row(value); workflowId(item.id);
  if (typeof item.code !== 'string' || !item.code) throw new Error('receipt_workflow_currency_invalid');
  return { id: item.id, code: item.code };
}
function exact(rows: unknown, id: string, kind: string) {
  if (!Array.isArray(rows) || rows.length !== 1 || row(rows[0]).id !== id) {
    throw new Error(`receipt_workflow_${kind}_unavailable`);
  }
  return row(rows[0]);
}
const notApplicable = () => ({ outcome: 'not_applicable', data: null } as const);
const unmapped = () => ({ outcome: 'unmapped', data: null } as const);

export async function readReceiptContractStatus(config: {
  accountId: string; receiptId: string; contractId: string; externalTenantId: string;
}) {
  for (const value of Object.values(config)) workflowId(value);
  const tenant = (await connectionContext()).externalTenantId;
  if (tenant !== config.externalTenantId) throw new Error('receipt_workflow_tenant_mismatch');
  const account = await getRecord('accounts', config.accountId);
  if (account.recordId !== config.accountId) throw new Error('receipt_workflow_account_mismatch');
  const owner = account.values.owner_id;
  if (typeof owner !== 'string' || !owner) return unmapped();
  workflowId(owner);
  const member = await getMember(owner);
  if (member.id !== owner || member.status !== 'active') throw new Error('receipt_workflow_owner_unavailable');
  const set = await findCustomerSet({ environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: tenant });
  if (!set) return unmapped();
  let link;
  try { link = await lookupLink(set.id, { localId: config.accountId }); }
  catch (error) {
    if (error instanceof OpenApiDataError && error.status === 404 && error.code === 'link_not_found') return unmapped();
    throw error;
  }
  workflowId(link.externalId);
  if (link.localId !== config.accountId || link.setId !== set.id) throw new Error('receipt_workflow_customer_mapping_invalid');
  const client = await createWorkspaceMemberErp(owner);
  if (client.externalTenantId !== tenant) throw new Error('receipt_workflow_tenant_mismatch');
  const { list: receiptRows } = await queryErpList(client.erp, {
    objectType: 'Receipt',
    fields: RECEIPT_WORKFLOW_FIELDS,
    criteriaStr: 'id = :receiptId',
    variables: { receiptId: config.receiptId },
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  const receipt = exact(receiptRows, config.receiptId, 'receipt');
  // 延迟回调可能对应已撤回的单据；不读取合同，也不产生财务提醒。
  if (receipt.billStatus !== 'BillStatus.effective') return notApplicable();
  if (receipt.settleObjectType !== 'Customer' || receipt.settleObjectId !== link.externalId) {
    throw new Error('receipt_workflow_customer_mismatch');
  }
  const items = receipt.receiptItems;
  if (receipt.contractId !== config.contractId || !Array.isArray(items) || !items.length
    || items.some(item => row(item).contractId !== config.contractId)) {
    throw new Error('receipt_workflow_contract_mismatch');
  }
  const receiptAmount = cents(receipt.originAmount);
  if (receiptAmount <= 0 || items.reduce((sum, item) => sum + cents(row(item).originAmount), 0) !== receiptAmount) {
    throw new Error('receipt_workflow_amount_invalid');
  }
  const { list: contractRows } = await queryErpList(client.erp, {
    objectType: 'ArContract',
    fields: CONTRACT_WORKFLOW_FIELDS,
    criteriaStr: 'id = :contractId',
    variables: { contractId: config.contractId },
    firstResult: 0,
    maxResult: 2,
    includeTotal: false,
  });
  const contract = exact(contractRows, config.contractId, 'contract');
  if (contract.customerId !== link.externalId) throw new Error('receipt_workflow_customer_mismatch');
  if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(contract.billStatus))) return notApplicable();
  const unit = currency(contract.currency);
  const receiptUnit = currency(receipt.currency);
  if (unit.id !== receiptUnit.id || unit.code !== receiptUnit.code) throw new Error('receipt_workflow_currency_mismatch');
  const total = cents(contract.originAmount), received = cents(contract.originReceiptAmount);
  if (total <= 0) throw new Error('receipt_workflow_amount_invalid');
  if (received < receiptAmount) throw new Error('receipt_workflow_balance_not_updated');
  if (typeof contract.code !== 'string' || !contract.code || typeof contract.name !== 'string' || !contract.name) {
    throw new Error('receipt_workflow_contract_label_invalid');
  }
  return { outcome: received >= total ? 'settled' : 'outstanding', data: {
    accountId: config.accountId, ownerMemberId: owner, receiptId: config.receiptId, contractId: config.contractId,
    contractCode: contract.code, contractName: contract.name, currencyCode: unit.code,
    receiptAmount: receiptAmount / 100, contractAmount: total / 100, receivedAmount: received / 100,
    outstandingAmount: Math.max(0, total - received) / 100,
  } } as const;
}
