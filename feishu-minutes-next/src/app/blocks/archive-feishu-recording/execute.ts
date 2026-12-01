import { defineWorkflowBlockExecute } from '@77-zhike/app-sdk/server';
import { loadReadyRecording, recordingArchiveIndex } from '../../../server/recording-workflow.js';
import { appendIndex } from '../../../server/reservations.js';
import block from './block.js';

export default defineWorkflowBlockExecute(block, async ({ config }) => {
  await loadReadyRecording(config.recordingRef);
  await appendIndex(recordingArchiveIndex, config.recordingRef);
  // 事件只登记待办；个人连接由独立的标准定时执行领取。
  return { outcome: 'pending_archive', data: { reason: 'organizer_import_required' } } as const;
});
