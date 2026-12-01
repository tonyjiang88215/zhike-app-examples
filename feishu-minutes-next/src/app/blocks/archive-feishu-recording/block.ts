import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'step', key: 'archive-feishu-recording', title: '标记飞书录制待归档',
  description: '确认录制已就绪并登记待办，等待归档计划；发起人也可从原对象提前导入。',
  connection: 'none',
  configSchema: { type: 'object', additionalProperties: false, required: ['recordingRef'], properties: {
    recordingRef: { type: 'string', description: '「飞书会议录制就绪」的录制引用' },
  } },
  outcomes: [{ id: 'pending_archive', label: '待归档', dataSchema: {
    type: 'object', additionalProperties: false, required: ['reason'],
    properties: { reason: { type: 'string', enum: ['organizer_import_required'] } },
  } }],
});
