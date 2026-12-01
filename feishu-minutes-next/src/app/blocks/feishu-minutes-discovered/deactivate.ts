import { defineWorkflowBlockDeactivate } from '@77-zhike/app-sdk/server';
import { discoveryNotificationRoute } from '../../../server/notification-route.js';
import block from './block.js';

export default defineWorkflowBlockDeactivate(block, async ({ activationId }) => discoveryNotificationRoute.deactivate(activationId));
