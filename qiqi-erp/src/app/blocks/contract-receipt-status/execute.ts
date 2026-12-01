import { defineWorkflowBlockExecute } from '@77-zhike/app-sdk/server';
import block from './block.js';
import { readReceiptContractStatus } from '../../../server/receipt-workflow.js';
export default defineWorkflowBlockExecute(block, async ({ config }) => readReceiptContractStatus(config));
