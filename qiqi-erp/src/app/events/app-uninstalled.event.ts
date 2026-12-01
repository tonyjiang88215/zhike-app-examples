import { disableSubscriptions } from '../../server/subscriptions.js';
import { deleteWebhookHandler, listWebhookHandlers } from '@77-zhike/app-sdk/server';
import { cleanupReceiptWorkflows } from '../../server/receipt-workflow-subscription.js';

export default async function appUninstalled() {
  // 只撤销本 App 的同步订阅；不得遍历删除工作区里其他 App 的 Webhook。
  try {
    try { await cleanupReceiptWorkflows(); }
    finally { await disableSubscriptions(); }
  }
  finally {
    for (const handler of await listWebhookHandlers()) await deleteWebhookHandler(handler.id);
  }
}
