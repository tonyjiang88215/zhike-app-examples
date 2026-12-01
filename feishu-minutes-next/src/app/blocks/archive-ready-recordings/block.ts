import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'step', key: 'archive-ready-recordings', title: '自动归档飞书录制', connection: 'none',
  description: '将已就绪的会议转写保存到原客户或商机，并通知发起人。',
  scheduledUserConnection: true,
  schedule: { cadence: 'daily', timeOfDay: '09:00', timezone: 'Asia/Shanghai' },
  configSchema: { type: 'object', properties: {}, additionalProperties: false },
  outcomes: [{ id: 'processed', label: '归档处理完成', dataSchema: {
    type: 'object', additionalProperties: false, required: ['archivedCount', 'pendingCount', 'notificationPendingCount'],
    properties: {
      archivedCount: { type: 'number', title: '本轮核对完成的记录数' },
      pendingCount: { type: 'number', title: '本批待续处理数' },
      notificationPendingCount: { type: 'number', title: '本轮待补通知数' },
    },
  } }],
});
