import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const built = await build({ entryPoints: ['src/server/erp-webhook.ts'], bundle: true, write: false, format: 'esm',
  platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') } });
const { erpWebhookSelfTest, inboundSignature } = await import(
  'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

const callbackUrl = 'https://test-integration-clm.77hub.com/runtime/webhooks/self-test-key';
const state = { tenant: 'tenant1', callbackUrl, verifyToken: 'SECRET-VERIFY-TOKEN' };

function store(value) {
  return { get: async key => (key === 'qiqi:customer-subscription:v1' && value ? JSON.stringify(value) : undefined),
    set: async () => {}, delete: async () => {} };
}

test('没有 ERP 订阅时不发任何请求，直接报缺订阅', async () => {
  globalThis.qiqiRuntimeTest = store(null);
  let called = false;
  const result = await erpWebhookSelfTest({ fetchImpl: async () => { called = true; return new Response(null, { status: 200 }); } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'erp_subscription_missing');
  assert.equal(called, false);
});

test('自检按与校验端相同的算法签名，并用 Tenant-Id 头把自己路由到 ERP 分支', async () => {
  // 判据关键：body/headers/签名三处都必须与 erpWebhook 的校验一致，否则自检会"假失败"。
  globalThis.qiqiRuntimeTest = store(state);
  const calls = [];
  const result = await erpWebhookSelfTest({ fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 200 }); } });
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, callbackUrl);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Tenant-Id'], state.tenant);          // 决定进入 ERP 分支
  assert.equal(init.headers['x-zhike-webhook-id'], undefined);    // 不能同时带智客头，否则被判来源歧义
  assert.equal(init.headers.signature, await inboundSignature(callbackUrl, state.tenant, init.body, state.verifyToken));
  const body = JSON.parse(init.body);
  assert.equal(body.tenantId, state.tenant);
  // 自检必须选一个不匹配任何业务分支的 objectName，否则会触发真实同步。
  assert.equal(body.objectName, 'SelfTest');
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
});

test('自检失败时返回状态码与去敏后的响应片段，且绝不泄露 verifyToken', async () => {
  globalThis.qiqiRuntimeTest = store(state);
  const failure = await erpWebhookSelfTest({ fetchImpl: async () => new Response(`erp_webhook_signature_invalid ${state.verifyToken}`, { status: 400 }) });
  assert.equal(failure.ok, false);
  assert.equal(failure.status, 400);
  assert.ok(failure.detail.includes('erp_webhook_signature_invalid'));
  assert.ok(!failure.detail.includes(state.verifyToken), 'detail 里必须抹掉 verifyToken');
  const transport = await erpWebhookSelfTest({ fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(transport.ok, false);
  assert.equal(transport.reason, 'transport:TypeError');
  assert.ok(!JSON.stringify(transport).includes(state.verifyToken));
});
