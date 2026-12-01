import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const bundled = await build({ entryPoints: ['src/app/events/app-uninstalled.event.ts'], bundle: true,
  write: false, format: 'esm', platform: 'node', alias: {
    '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs'),
  }, plugins: [{ name: 'subscriptions-port', setup(plugin) {
    plugin.onResolve({ filter: /receipt-workflow-subscription\.js$/ }, () => ({ path: 'receipt-workflow', namespace: 'fixture' }));
    plugin.onResolve({ filter: /subscriptions\.js$/ }, () => ({ path: 'subscriptions', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({
      contents: args.path === 'receipt-workflow'
        ? 'export const cleanupReceiptWorkflows = () => globalThis.uninstallTest.cleanupReceiptWorkflows();'
        : 'export const disableSubscriptions = () => globalThis.uninstallTest.disableSubscriptions();',
    }));
  } }] });
const { default: uninstall } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

test('卸载只清理本 App 同步订阅与 Handler，不批量删除工作区 Webhook', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('uninstall_must_not_list_all_workspace_webhooks'); };
  globalThis.uninstallTest = { cleanupReceiptWorkflows: async () => calls.push('workflow'),
    disableSubscriptions: async () => calls.push('disable') };
  globalThis.qiqiRuntimeTest = {
    listWebhookHandlers: async () => [{ id: 'owned-handler' }],
    deleteWebhookHandler: async id => calls.push(`handler:${id}`),
  };
  try {
    await uninstall();
    assert.deepEqual(calls, ['workflow', 'disable', 'handler:owned-handler']);
  } finally { globalThis.fetch = originalFetch; delete globalThis.uninstallTest; delete globalThis.qiqiRuntimeTest; }
});

test('远端订阅清理失败时仍先停用本 App Handler，并保留失败供重试', async () => {
  const calls = [];
  globalThis.uninstallTest = { cleanupReceiptWorkflows: async () => {},
    disableSubscriptions: async () => { throw new Error('remote_cleanup_failed'); } };
  globalThis.qiqiRuntimeTest = {
    listWebhookHandlers: async () => [{ id: 'owned-handler' }],
    deleteWebhookHandler: async id => calls.push(id),
  };
  try {
    await assert.rejects(uninstall(), /remote_cleanup_failed/);
    assert.deepEqual(calls, ['owned-handler']);
  } finally { delete globalThis.uninstallTest; delete globalThis.qiqiRuntimeTest; }
});

test('工作流订阅清理失败仍执行原客户同步与 Handler 清理', async () => {
  const calls = [];
  globalThis.uninstallTest = { cleanupReceiptWorkflows: async () => { throw new Error('workflow_cleanup_failed'); },
    disableSubscriptions: async () => calls.push('disable') };
  globalThis.qiqiRuntimeTest = { listWebhookHandlers: async () => [{ id: 'owned-handler' }],
    deleteWebhookHandler: async id => calls.push(id) };
  try {
    await assert.rejects(uninstall(), /workflow_cleanup_failed/);
    assert.deepEqual(calls, ['disable', 'owned-handler']);
  } finally { delete globalThis.uninstallTest; delete globalThis.qiqiRuntimeTest; }
});
