import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

async function functionUnderTest(entry) {
  const built = await build({ entryPoints: [`src/server/functions/${entry}.server.ts`], bundle: true,
    write: false, format: 'esm', platform: 'node', alias: {
      '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs'),
    }, plugins: [{ name: 'subscription-port', setup(plugin) {
      plugin.onResolve({ filter: /subscriptions\.js$/ }, () => ({ path: 'subscriptions', namespace: 'fixture' }));
      plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
        export const SYNC_ENABLED = 'sync:enabled';
        export const runtimeCallbackUrl = value => globalThis.qiqiSubscriptionTest.runtimeCallbackUrl(value);
        export const setupSubscriptions = () => globalThis.qiqiSubscriptionTest.setupSubscriptions();
        export const disableSubscriptions = () => globalThis.qiqiSubscriptionTest.disableSubscriptions();
      ` }));
    } }] });
  return (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)).default;
}

const setupSync = await functionUnderTest('setup-sync');
const disableSync = await functionUnderTest('disable-sync');

test('管理员开启同步前先封住历史投递，建立回调与订阅后才放行', async () => {
  const store = new Map();
  const calls = [];
  globalThis.qiqiRuntimeTest = {
    requireWorkspaceAdmin: async () => calls.push('admin'),
    getSetting: async key => ({ key, value: { customerTypeId: 'CustomerType.externalCustomer',
      customerCategoryCode: '001' }, revision: 1 }),
    createWebhookHandler: async ({ fileName }) => {
      assert.equal(fileName, 'qiqi-customer'); calls.push('handler');
      return { url: 'https://example.test/runtime/webhooks/qiqi-customer' };
    },
    get: async key => store.get(key), set: async (key, value) => { store.set(key, value); calls.push(`set:${key}:${value}`); },
  };
  globalThis.qiqiSubscriptionTest = {
    runtimeCallbackUrl: value => value,
    setupSubscriptions: async () => {
      calls.push('subscriptions');
      assert.equal(store.get('sync:enabled'), 'false');
      assert.equal(store.get('sync:callback-url'), 'https://example.test/runtime/webhooks/qiqi-customer');
      return { ready: true };
    },
  };
  try {
    assert.deepEqual(await setupSync(), { ready: true });
    assert.equal(store.get('sync:enabled'), 'true');
    assert.ok(calls.indexOf('subscriptions') < calls.indexOf('set:sync:enabled:true'));
  } finally { delete globalThis.qiqiRuntimeTest; delete globalThis.qiqiSubscriptionTest; }
});

test('订阅只完成一侧时保持关闭，关闭动作委托先阻断后清理', async () => {
  const store = new Map();
  globalThis.qiqiRuntimeTest = {
    requireWorkspaceAdmin: async () => {},
    getSetting: async key => ({ key, value: { customerTypeId: 'CustomerType.externalCustomer',
      customerCategoryCode: '001' }, revision: 1 }),
    createWebhookHandler: async () => ({ url: 'https://example.test/runtime/webhooks/qiqi-customer' }),
    get: async key => store.get(key), set: async (key, value) => store.set(key, value),
  };
  globalThis.qiqiSubscriptionTest = {
    runtimeCallbackUrl: value => value,
    setupSubscriptions: async () => { throw new Error('partial_subscription'); },
    disableSubscriptions: async () => { store.set('sync:enabled', 'false'); return { enabled: false }; },
  };
  try {
    await assert.rejects(setupSync(), /partial_subscription/);
    assert.equal(store.get('sync:enabled'), 'false');
    assert.deepEqual(await disableSync(), { enabled: false });
  } finally { delete globalThis.qiqiRuntimeTest; delete globalThis.qiqiSubscriptionTest; }
});
