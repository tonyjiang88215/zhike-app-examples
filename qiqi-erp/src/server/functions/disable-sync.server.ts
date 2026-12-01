import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { disableSubscriptions } from '../subscriptions.js';

export default async function disableSync() {
  await requireWorkspaceAdmin();
  return disableSubscriptions();
}
