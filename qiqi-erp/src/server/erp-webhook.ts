import { syncContactDelete } from './contact-delete.js';
import { readErpSubscription } from './subscriptions.js';
import { connectionContext } from './erp-context.js';
import { reverseCustomer, reverseMobile } from './reverse.js';
import { reverseCustomerName } from './customer-name.js';

/**
 * 入站签名 = `SHA1(callbackUrl + JSON.stringify({'Tenant-Id': tenant}) + body + verifyToken)`。
 *
 * 提取成函数是为了让**校验端与自检端共用同一份实现** —— 两边各写一遍必然漂移，
 * 而签名不一致的失败看起来和"ERP 没推送"一模一样。
 */
export async function inboundSignature(callbackUrl: string, tenant: string, body: string, verifyToken: string) {
  const digest = await crypto.subtle.digest('SHA-1',
    new TextEncoder().encode(callbackUrl + JSON.stringify({ 'Tenant-Id': tenant }) + body + verifyToken));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(expected: string, actual: string) {
  let difference = expected.length ^ actual.length;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ (actual.charCodeAt(i) || 0);
  return difference === 0;
}

export async function erpWebhook(request: Request, invocationId: string) {
  console.warn('qiqi_erp_subscription_read_started');
  const state = await readErpSubscription();
  console.warn('qiqi_erp_subscription_read_completed');
  if (!state || request.headers.get('Tenant-Id') !== state.tenant) throw new Error('erp_webhook_tenant_invalid');
  const body = await request.text();
  const expected = await inboundSignature(state.callbackUrl, state.tenant, body, state.verifyToken);
  if (!timingSafeEqual(expected, request.headers.get('signature') ?? '')) throw new Error('erp_webhook_signature_invalid');
  const event = JSON.parse(body);
  if (event.tenantId !== state.tenant || typeof event.objectId !== 'string') throw new Error('erp_event_identity_invalid');
  console.warn('qiqi_erp_event_received', {objectName:event.objectName, operation:event.operation, objectId:event.objectId});
  if ((await connectionContext()).externalTenantId !== state.tenant) throw new Error('erp_connection_tenant_changed');
  if (event.objectName === 'PublicContact' && event.operation === 'delete') await syncContactDelete(event.objectId, 'external', invocationId, state.tenant);
  else if (event.objectName === 'Customer' && event.operation === 'create') await reverseCustomer(event.objectId,state.tenant,invocationId);
  else if (event.objectName === 'Customer' && event.operation === 'update') await reverseCustomerName(event.objectId,state.tenant,invocationId);
  else if (event.objectName === 'PublicContact' && event.operation === 'update') await reverseMobile(event.objectId,state.tenant,invocationId);
  return new Response(null,{status:200});
}

export type SelfTestResult = { ok: boolean; status?: number; reason?: string; detail?: string; elapsedMs: number };

/**
 * 入站回调自检：用**已保存的** callbackUrl / verifyToken / 租户，按与校验端完全相同的算法签一份请求，
 * 打回自己的 handler，从而把两件事彻底分开 ——
 * 「我们的 webhook 能不能被调用」 vs 「ERP 到底有没有推送」。
 *
 * 故意用 `objectName: 'SelfTest'`：它不匹配任何业务分支，因此不会产生写入或同步。
 * 只走：可达 → 路由到 ERP 分支 → 读订阅状态 → 验签通过 → 返回 200（其中还顺带验证连接可用）。
 */
export async function erpWebhookSelfTest({ fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): Promise<SelfTestResult> {
  const started = Date.now();
  const state = await readErpSubscription();
  if (!state) return { ok: false, reason: 'erp_subscription_missing', elapsedMs: Date.now() - started };
  const body = JSON.stringify({ tenantId: state.tenant, objectName: 'SelfTest', operation: 'noop', objectId: 'self-test' });
  const signature = await inboundSignature(state.callbackUrl, state.tenant, body, state.verifyToken);
  try {
    const response = await fetchImpl(state.callbackUrl, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Tenant-Id': state.tenant, signature },
      body, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    const elapsedMs = Date.now() - started;
    const detail = response.ok ? '' : (await response.text().catch(() => ''))
      .split(state.verifyToken).join('[redacted]').slice(0, 300);
    console.warn('qiqi_erp_webhook_self_test', { status: response.status, ok: response.ok, elapsedMs });
    return { ok: response.ok, status: response.status, ...(detail ? { detail } : {}), elapsedMs };
  } catch (error) {
    // 只记错误类型，不记消息 —— 消息里可能带 callbackUrl。
    const reason = error instanceof Error ? error.name : 'unknown';
    console.warn('qiqi_erp_webhook_self_test_failed', { reason, elapsedMs: Date.now() - started });
    return { ok: false, reason: `transport:${reason}`, elapsedMs: Date.now() - started };
  }
}
