import { defineWorkflowBlockActivate } from '@77-zhike/app-sdk/server';
import { discoveryNotificationRoute } from '../../../server/notification-route.js';
import block from './block.js';

export default defineWorkflowBlockActivate(block, async ({ activationId, triggerCallbackUrl }) =>
  discoveryNotificationRoute.activate(activationId, triggerCallbackUrl));
