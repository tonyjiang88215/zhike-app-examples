import { defineWorkflowBlockTrigger } from '@77-zhike/app-sdk/server';
import { receiveArchiveCompleted } from '../../../server/archive-notification.js';
import block from './block.js';

export default defineWorkflowBlockTrigger(block, async ({ body }) => receiveArchiveCompleted(body));
