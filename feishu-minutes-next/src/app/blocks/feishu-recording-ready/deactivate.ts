import { defineWorkflowBlockDeactivate } from '@77-zhike/app-sdk/server';
import { deactivateRecordingWorkflow } from '../../../server/recording-workflow.js';
import block from './block.js';

export default defineWorkflowBlockDeactivate(block, async ({ activationId }) => deactivateRecordingWorkflow(activationId));
