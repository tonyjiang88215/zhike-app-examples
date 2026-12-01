import { defineWorkflowBlock } from '@77-zhike/app-sdk/server';

export default defineWorkflowBlock({
  type: 'trigger', key: 'feishu-recording-ready', title: '飞书会议录制就绪',
  description: '当前记录发起的会议已结束，并收到同一场会议的妙记来源。',
  connection: 'workspace',
  configSchema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  outcomes: [{
    id: 'recording_ready', label: '录制就绪',
    dataSchema: { type: 'object', additionalProperties: false, required: ['recordingRef'], properties: {
      recordingRef: { type: 'string', description: '本安装内已核对的录制引用' },
    } },
  }],
});
