import { defineWorkflowBlockExecute } from '@77-zhike/app-sdk/server';
import { discoverOwnedMinutes } from '../../../server/minutes-discovery.js';
import block from './block.js';

export default defineWorkflowBlockExecute(block, async () => ({
  outcome: 'scanned' as const,
  data: await discoverOwnedMinutes(),
}));
