import { defineWorkflowBlockActivate } from '@77-zhike/app-sdk/server';
import block from './block.js';
import { activateReceipt } from '../../../server/receipt-workflow-subscription.js';
export default defineWorkflowBlockActivate(block, async ({ config, ...input }) => activateReceipt({ ...input, receiptId: config.receiptId }));
