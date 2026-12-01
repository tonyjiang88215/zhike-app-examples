import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'step', key: 'discover-owned-minutes', title: '查找新妙记',
  description: '查找已连接成员本人的飞书妙记。', connection: 'none',
  scheduledUserConnection: true,
  schedule: { cadence: 'daily', timeOfDay: '09:00', timezone: 'Asia/Shanghai' },
  configSchema: { type: 'object', properties: {}, additionalProperties: false },
  outcomes: [{ id: 'scanned', label: '扫描完成', dataSchema: {
    type: 'object', additionalProperties: false, required: ['discoveredCount', 'pendingNotificationCount'],
    properties: {
      discoveredCount: { type: 'number', title: '新增数量' },
      pendingNotificationCount: { type: 'number', title: '本轮待处理的通知批次数' },
      coverage: { type: 'string', enum: ['complete', 'pending', 'gap'], title: '扫描覆盖状态' },
    },
  } }],
});
