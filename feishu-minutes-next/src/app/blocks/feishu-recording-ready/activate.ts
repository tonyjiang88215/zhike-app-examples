import { defineWorkflowBlockActivate } from '@77-zhike/app-sdk/server';
import { activateRecordingWorkflow } from '../../../server/recording-workflow.js';
import block from './block.js';

export default defineWorkflowBlockActivate(block, async ({ activationId, triggerCallbackUrl }) =>
  activateRecordingWorkflow(activationId, triggerCallbackUrl));
