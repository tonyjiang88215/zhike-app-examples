import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'trigger', key: 'feishu-archive-completed', title: '飞书妙记已归档',
  description: '完整转写已保存到原客户或商机的附件。',
  connection: 'none',
  configSchema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  outcomes: [{
    id: 'archived', label: '已归档',
    dataSchema: { type: 'object', additionalProperties: false, required: ['recipientMemberId', 'objectType', 'objectId', 'attachmentId'], properties: {
      contextRefs: { type: 'string', description: '供基础通知解析的 JSON 对象附件定位' },
      starterMessage: { type: 'string', description: '基础通知 AI 协助处理说明' },
      recipientMemberId: { type: 'string', description: '原预约发起人的智客成员 ID' },
      objectType: { type: 'string', enum: ['accounts', 'opportunities'], description: '原对象类型' },
      objectId: { type: 'string', description: '原对象 ID' },
      attachmentId: { type: 'string', description: '原对象的归档附件 ID' },
    } },
  }],
});
