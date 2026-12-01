import { defineWorkflowBlockExecute } from '@77-zhike/app-sdk/server';
import { archiveReadyRecordings } from '../../../server/automatic-archive.js';
import block from './block.js';

export default defineWorkflowBlockExecute(block, async () => ({
  outcome: 'processed' as const, data: await archiveReadyRecordings(),
}));
