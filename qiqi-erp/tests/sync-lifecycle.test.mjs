import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { ZHIKE_OPEN_API_BASE } from '../src/server/platform-endpoints.ts';

import { gqlListResult, v1Ok } from './helpers/graphql-mock.mjs';

const OPEN_API_PATH = new URL(ZHIKE_OPEN_API_BASE).pathname;

const bundled = await build({
  entryPoints: ['src/server/subscriptions.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const subscriptions = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const callbackUrl = 'https://test-integration-clm.77hub.com/runtime/webhooks/customer-sync';
const platformSubscriptions = subscriptions.ZHIKE_SUBSCRIPTIONS.map(([eventType, objectSlug]) => ({
  eventType,
  filter: { field: 'id.objectSlug', operator: 'equals', value: objectSlug },
}));

test('安装后没有订阅状态时保持关闭，读取状态不产生网络请求', async () => {
  const store = new Map();
  globalThis.qiqiRuntimeTest = {
    get: async key => store.get(key),
    set: async (key, value) => store.set(key, value),
    delete: async key => store.delete(key),
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('disabled_status_must_not_fetch'); };
  try {
    assert.deepEqual(await subscriptions.readSyncStatus(), {
      state: 'disabled', enabled: false, message: '客户与联系人同步当前未启用。',
    });
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
});

test('两端状态、五类平台订阅及签名密钥齐全时显示已启用', async () => {
  const state = { tenant: 'tenant1', callbackUrl, verifyToken: 'verify', subscriptionId: 'erp-webhook' };
  const store = new Map([
    ['qiqi:customer-subscription:v1', JSON.stringify(state)],
    ['sync:enabled', 'true'],
    ['sync:callback-url', callbackUrl],
    ['webhook:platform-webhook', 'stored-secret'],
  ]);
  globalThis.qiqiRuntimeTest = {
    get: async key => store.get(key),
    set: async (key, value) => store.set(key, value),
    delete: async key => store.delete(key),
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(new URL(String(url)).pathname, `${OPEN_API_PATH}/webhooks`);
    return Response.json({ items: [{ id: 'platform-webhook', targetUrl: 'https://test-integration-clm.77hub.com/…',
      subscriptions: platformSubscriptions }] });
  };
  try {
    assert.deepEqual(await subscriptions.readSyncStatus(), {
      state: 'enabled', enabled: true, message: '客户与联系人双向同步已启用。',
    });
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
});

test('关闭同步只删除本 App 的两端订阅，保留客户对应关系', async () => {
  const state = { tenant: 'tenant1', callbackUrl, verifyToken: 'verify', subscriptionId: 'erp-webhook' };
  const store = new Map([
    ['qiqi:customer-subscription:v1', JSON.stringify(state)],
    ['sync:enabled', 'true'],
    ['sync:callback-url', callbackUrl],
    ['webhook:platform-webhook', 'stored-secret'],
    ['customer-mapping:fixture', 'must-remain'],
  ]);
  let erpPresent = true;
  const deleted = [];
  globalThis.qiqiRuntimeTest = {
    get: async key => store.get(key),
    set: async (key, value) => store.set(key, value),
    delete: async key => store.delete(key),
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    if (path === '/erx/api/v1/graphql') {
      const rows = erpPresent ? [{ id: 'erp-webhook', callbackUrl, verifyToken: 'verify' }] : [];
      return v1Ok(gqlListResult(rows));
    }
    if (path === '/erx/api/v1/objects/WebHookDef/erp-webhook' && init.method === 'DELETE') {
      erpPresent = false;
      deleted.push('erp-webhook');
      return v1Ok({ id: 'erp-webhook' });
    }
    if (path === `${OPEN_API_PATH}/webhooks` && !init.method) {
      return Response.json({ items: [{ id: 'platform-webhook', targetUrl: 'https://test-integration-clm.77hub.com/…',
        subscriptions: platformSubscriptions }] });
    }
    if (path === `${OPEN_API_PATH}/webhooks/platform-webhook` && init.method === 'DELETE') {
      deleted.push('platform-webhook');
      return new Response(null, { status: 204 });
    }
    throw new Error(`unexpected_request:${path}`);
  };
  try {
    assert.equal((await subscriptions.disableSubscriptions()).state, 'disabled');
    assert.deepEqual(deleted, ['erp-webhook', 'platform-webhook']);
    assert.equal(store.has('qiqi:customer-subscription:v1'), false);
    assert.equal(store.get('sync:enabled'), 'false');
    assert.equal(store.has('webhook:platform-webhook'), false);
    assert.equal(store.get('customer-mapping:fixture'), 'must-remain');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
});

test('安装生命周期默认不准备回调或开启记录订阅', async () => {
  const appInstalledBundle = await build({
    entryPoints: ['src/app/events/app-installed.event.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
  });
  const { default: appInstalled } = await import(`data:text/javascript;base64,${Buffer.from(appInstalledBundle.outputFiles[0].text).toString('base64')}`);
  const calls = [];
  globalThis.qiqiRuntimeTest = {
    createWebhookHandler: async () => { throw new Error('read_only_demo_must_not_create_handler'); },
    set: async (...args) => calls.push(args),
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('install_must_not_create_subscription'); };
  try {
    await appInstalled();
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
});
