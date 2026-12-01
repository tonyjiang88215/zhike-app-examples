import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({ type: 'step', key: 'contract-receipt-status', title: '查询合同回款状态',
  description: '按智客客户负责人权限读取指定收款单与合同的实时累计回款。仅支持单合同、相同币种、两位小数。',
  connection: 'workspace', configSchema: { type: 'object', additionalProperties: false,
    required: ['accountId', 'receiptId', 'contractId', 'externalTenantId'], properties: {
      accountId: { type: 'string', minLength: 1, description: '智客客户 ID；使用该客户负责人作为执行身份' },
      receiptId: { type: 'string', minLength: 1, description: '绑定 Trigger 的 receiptId' },
      contractId: { type: 'string', minLength: 1, description: '本次验证的企企应收合同 ID' },
      externalTenantId: { type: 'string', minLength: 1, description: '绑定 Trigger 的 externalTenantId' },
    } }, outcomes: [
      { id: 'outstanding', label: '部分回款', dataSchema: { type: 'object', additionalProperties: false,
        required: ['accountId', 'ownerMemberId', 'receiptId', 'contractId', 'contractCode', 'contractName', 'currencyCode',
          'receiptAmount', 'contractAmount', 'receivedAmount', 'outstandingAmount'],
        properties: { accountId: { type: 'string' }, ownerMemberId: { type: 'string' }, receiptId: { type: 'string' },
          contractId: { type: 'string' }, contractCode: { type: 'string' }, contractName: { type: 'string' },
          currencyCode: { type: 'string' }, receiptAmount: { type: 'number' }, contractAmount: { type: 'number' },
          receivedAmount: { type: 'number' }, outstandingAmount: { type: 'number' } } } },
      { id: 'settled', label: '已结清', dataSchema: { type: 'object', additionalProperties: false,
        required: ['accountId', 'ownerMemberId', 'receiptId', 'contractId', 'contractCode', 'contractName', 'currencyCode',
          'receiptAmount', 'contractAmount', 'receivedAmount', 'outstandingAmount'],
        properties: { accountId: { type: 'string' }, ownerMemberId: { type: 'string' }, receiptId: { type: 'string' },
          contractId: { type: 'string' }, contractCode: { type: 'string' }, contractName: { type: 'string' },
          currencyCode: { type: 'string' }, receiptAmount: { type: 'number' }, contractAmount: { type: 'number' },
          receivedAmount: { type: 'number' }, outstandingAmount: { type: 'number' } } } },
      { id: 'not_applicable', label: '单据当前不适用', dataSchema: null },
      { id: 'unmapped', label: '客户或负责人未映射', dataSchema: null },
    ],
});
