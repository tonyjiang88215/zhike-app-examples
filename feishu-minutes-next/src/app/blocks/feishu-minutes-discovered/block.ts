import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'trigger', key: 'feishu-minutes-discovered', title: '飞书妙记待同步',
  description: '将本轮新增的飞书妙记提醒给所属成员。', connection: 'none',
  userConnectionRecheckFor: 'steps/discover-owned-minutes',
  configSchema: { type: 'object', properties: {}, additionalProperties: false },
  outcomes: [{ id: 'discovered', label: '发现新妙记', dataSchema: {
    type: 'object', additionalProperties: false, required: ['recipientMemberId', 'contextRefs', 'starterMessage'],
    properties: {
      recipientMemberId: { type: 'string', description: '妙记所属的智客成员' },
      contextRefs: { type: 'string', description: '供基础通知解析的 JSON 本人附件定位' },
      starterMessage: { type: 'string', description: '基础通知 AI 协助的处理说明' },
    },
  } }],
});
