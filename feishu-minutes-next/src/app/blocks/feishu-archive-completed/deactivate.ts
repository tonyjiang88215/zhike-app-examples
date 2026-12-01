import { defineWorkflowBlockDeactivate } from '@77-zhike/app-sdk/server';
import { deactivateArchiveNotification } from '../../../server/archive-notification.js';
import block from './block.js';

export default defineWorkflowBlockDeactivate(block, async ({ activationId }) => deactivateArchiveNotification(activationId));
