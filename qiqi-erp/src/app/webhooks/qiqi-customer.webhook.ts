import { syncContactDelete } from '../../server/contact-delete.js';
import { erpWebhook } from '../../server/erp-webhook.js';
import { zhike } from '../../server/zhike-api.js';
import type { WebhookContext } from '@77-zhike/app-sdk/server';
import { kv } from '@77-zhike/app-sdk/server';
import { syncCustomer } from '../../server/customer.js';
import { syncContact } from '../../server/contact.js';
import { syncCustomerName } from '../../server/customer-name.js';
import { SYNC_ENABLED } from '../../server/subscriptions.js';

export async function handleQiqiCustomer(request: Request, context: WebhookContext) {
  console.warn('qiqi_customer_webhook_started', { invocationId: context.invocationId, attemptId: context.attemptId });
  if (request.headers.has('signature') || request.headers.has('Tenant-Id')) {
    if (request.headers.has('x-zhike-webhook-id') || request.headers.has('x-zhike-signature')) throw new Error('webhook_source_ambiguous');
    return erpWebhook(request, context.invocationId);
  }
  const webhookId = request.headers.get('x-zhike-webhook-id');
  const signature = request.headers.get('x-zhike-signature');
  const deliveryId = request.headers.get('idempotency-key');
  if (!webhookId || !signature || !deliveryId) throw new Error('webhook_identity_invalid');
  console.warn('qiqi_signature_secret_read_started');
  const stored = await kv.get(`webhook:${webhookId}`);
  console.warn('qiqi_signature_secret_read_completed');
  if (!stored) throw new Error('webhook_secret_missing');
  const { secret } = JSON.parse(stored);
  if (typeof secret !== 'string') throw new Error('webhook_secret_invalid');
  const body = await request.text();
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const expected = `v1=${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
  let difference = expected.length ^ signature.length;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ (signature.charCodeAt(i) || 0);
  if (difference) throw new Error('webhook_signature_invalid');
  const parsed = JSON.parse(body);
  if (parsed.webhookId !== webhookId || !Array.isArray(parsed.events)) throw new Error('webhook_body_invalid');
  if (await kv.get(`delivery:${deliveryId}`)) return new Response(null, { status: 200 });
  const self = await zhike('/self');
  for (const event of parsed.events) {
    if (event.id?.workspaceId !== self.workspaceId) throw new Error('webhook_workspace_mismatch');
    if (event.actor?.type === 'integration' && event.actor.id === self.clientId) continue;
    if (event.eventType === 'record.deleted' && event.id?.objectSlug === 'contacts') await syncContactDelete(event.id.recordId, 'local', context.invocationId);
    if (event.eventType === 'record.created' && event.id?.objectSlug === 'accounts') await syncCustomer(event.id.recordId, context.invocationId);
    if (event.eventType === 'record.updated' && event.id?.objectSlug === 'accounts'
      && event.id.fieldSlug === 'name') await syncCustomerName(event.id.recordId, context.invocationId);
    if (event.eventType === 'record.created' && event.id?.objectSlug === 'contacts') await syncContact(event.id.recordId, 'create', context.invocationId);
    if (event.eventType === 'record.updated' && event.id?.objectSlug === 'contacts'
      && event.id.fieldSlug === 'phone') await syncContact(event.id.recordId, 'mobile', context.invocationId);
    if (event.eventType === 'record.updated' && event.id?.objectSlug === 'contacts'
      && event.id.fieldSlug === 'account_ids') await syncContact(event.id.recordId, 'relations', context.invocationId);
  }
  await kv.set(`delivery:${deliveryId}`, 'completed', { ttlInSeconds: 172800 });
  return new Response(null, { status: 200 });
}

export default async function qiqiCustomerWebhook(request: Request, context: WebhookContext) {
  // 安装、断连、关闭及半完成的订阅均默认拒绝业务事件写入。
  if (await kv.get(SYNC_ENABLED) !== 'true') return new Response(null, { status: 204 });
  return handleQiqiCustomer(request, context);
}
