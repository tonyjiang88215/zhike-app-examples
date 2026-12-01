import { defineWorkflowBlockTrigger } from '@77-zhike/app-sdk/server';
import { receiveDiscoveredMinutes } from '../../../server/discovery-outbox.js';
import block from './block.js';

export default defineWorkflowBlockTrigger(block, async ({ body }) => receiveDiscoveredMinutes(body));
