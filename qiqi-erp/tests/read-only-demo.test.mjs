import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const built = await build({
  entryPoints: ['src/app/webhooks/qiqi-customer.webhook.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const { default: handler } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('默认关闭时忽略历史双向同步事件且不调用业务能力', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('read_only_demo_must_not_fetch'); };
  globalThis.qiqiRuntimeTest = { get: async key => {
    assert.equal(key, 'sync:enabled');
    return null;
  } };
  try {
    const response = await handler(new Request('https://example.test/runtime/webhooks/existing', {
      method: 'POST',
      body: JSON.stringify({ eventType: 'record.updated' }),
    }), { invocationId: 'invocation-1', attemptId: 'attempt-1' });
    assert.equal(response.status, 204);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
});

test('显式开启后旧的演示短路被移除，事件进入验签路径', async () => {
  globalThis.qiqiRuntimeTest = { get: async key => key === 'sync:enabled' ? 'true' : null };
  try {
    await assert.rejects(handler(new Request('https://example.test/runtime/webhooks/existing', {
      method: 'POST', body: '{}',
    }), { invocationId: 'invocation-2', attemptId: 'attempt-2' }), /webhook_identity_invalid/);
  } finally { delete globalThis.qiqiRuntimeTest; }
});
