import { createWebhookHandler, kv, requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { runtimeCallbackUrl, setupSubscriptions, SYNC_ENABLED } from '../subscriptions.js';
import { requireCustomerSyncConfig } from '../erp/customer-sync-config.js';

export default async function setupSync() {
  await requireWorkspaceAdmin();
  await requireCustomerSyncConfig();
  await kv.set(SYNC_ENABLED, 'false');
  const handler = await createWebhookHandler({ fileName: 'qiqi-customer' });
  const callbackUrl = runtimeCallbackUrl(handler.url);
  const existing = await kv.get('sync:callback-url');
  if (existing && existing !== callbackUrl) throw new Error('erp_subscription_identity_changed');
  await kv.set('sync:callback-url', callbackUrl);
  const result = await setupSubscriptions();
  if (!result.ready) throw new Error('sync_subscription_incomplete');
  await kv.set(SYNC_ENABLED, 'true');
  return result;
}
