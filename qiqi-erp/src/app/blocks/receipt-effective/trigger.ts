import { defineWorkflowBlockTrigger } from '@77-zhike/app-sdk/server';
import block from './block.js';
import { receiveReceipt } from '../../../server/receipt-workflow-subscription.js';
export default defineWorkflowBlockTrigger(block, async ({ config, ...input }) => receiveReceipt({ ...input, receiptId: config.receiptId }));
