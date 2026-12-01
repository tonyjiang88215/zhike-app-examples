import { defineWorkflowBlockTrigger } from '@77-zhike/app-sdk/server';
import { receiveRecordingReady } from '../../../server/recording-workflow.js';
import block from './block.js';

export default defineWorkflowBlockTrigger(block, async ({ body }) => receiveRecordingReady(body));
