import { defineWorkflowBlockDeactivate } from '@77-zhike/app-sdk/server';
import block from './block.js';
import { deactivateReceipt } from '../../../server/receipt-workflow-subscription.js';
export default defineWorkflowBlockDeactivate(block, async (input) => deactivateReceipt(input));
