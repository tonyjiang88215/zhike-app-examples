import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { erpWebhookSelfTest } from '../erp-webhook.js';

/** 设置页的「自检回调连通性」按钮：只做一次自签名回环请求，不产生业务写入。 */
export default async function () {
  await requireWorkspaceAdmin();
  return { ...await erpWebhookSelfTest() };
}
