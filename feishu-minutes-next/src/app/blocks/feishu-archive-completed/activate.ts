import { defineWorkflowBlockActivate } from '@77-zhike/app-sdk/server';
import { activateArchiveNotification } from '../../../server/archive-notification.js';
import block from './block.js';

export default defineWorkflowBlockActivate(block, async ({ activationId, triggerCallbackUrl }) =>
  activateArchiveNotification(activationId, triggerCallbackUrl));
