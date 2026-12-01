import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'trigger', key: 'receipt-effective', title: '指定收款单首次生效',
  description: '仅验证指定企企收款单的首次生效；生效不代表银行到账。', connection: 'workspace',
  requestHeaders: ['signature', 'tenant-id', 'x-zhike-activation-id'],
  configSchema: { type: 'object', required: ['receiptId'], additionalProperties: false,
    properties: { receiptId: { type: 'string', minLength: 1, description: '企企收款单 ID（仅此单据触发）' } } },
  outcomes: [{ id: 'effective', label: '首次生效', dataSchema: { type: 'object',
    required: ['receiptId', 'externalTenantId'], additionalProperties: false,
    properties: { receiptId: { type: 'string' }, externalTenantId: { type: 'string' } } } }],
});
