import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { readSyncStatus } from '../subscriptions.js';

export default async function readCustomerSyncStatus() {
  await requireWorkspaceAdmin();
  return readSyncStatus();
}
