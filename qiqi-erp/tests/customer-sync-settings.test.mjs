import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundled = await build({ entryPoints: ['src/server/erp/customer-sync-config.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'sdk', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const getSetting = key => globalThis.customerSyncSettingsTest.getSetting(key);
      export const setSetting = (...args) => globalThis.customerSyncSettingsTest.setSetting(...args);
      export const requireWorkspaceAdmin = () => globalThis.customerSyncSettingsTest.requireWorkspaceAdmin();
    ` }));
  } }] });
const module = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

function fixture(value = null, revision = 0) {
  const writes = [];
  globalThis.customerSyncSettingsTest = {
    getSetting: async key => ({ key, value, revision }),
    setSetting: async (key, next, options) => {
      writes.push({ key, value: next, options });
      return { key, value: next, revision: revision + 1 };
    },
    requireWorkspaceAdmin: async () => {},
  };
  return writes;
}

test('新安装只预置标准客户类型，不猜租户客户分类', async () => {
  fixture();
  try {
    assert.deepEqual((await module.readCustomerSyncConfig()).config, {
      customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: '',
    });
    await assert.rejects(module.requireCustomerSyncConfig(), /customer_sync_config_required/);
  } finally { delete globalThis.customerSyncSettingsTest; }
});

test('管理员按 revision 保存目标租户的客户分类', async () => {
  const writes = fixture(null, 2);
  const config = { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: 'A001' };
  try {
    assert.deepEqual(await module.saveCustomerSyncSettings({ config, expectedRevision: 2 }), {
      config, revision: 3,
    });
    assert.deepEqual(writes, [{ key: module.CUSTOMER_SYNC_SETTING_KEY, value: config,
      options: { expectedRevision: 2 } }]);
  } finally { delete globalThis.customerSyncSettingsTest; }
});

test('空分类、非法编码、非法 revision 和普通成员都不能写入', async () => {
  for (const input of [
    { config: { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: '' }, expectedRevision: 0 },
    { config: { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: "x'" }, expectedRevision: 0 },
    { config: { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: 'A001' }, expectedRevision: -1 },
  ]) {
    const writes = fixture();
    try { await assert.rejects(module.saveCustomerSyncSettings(input)); assert.equal(writes.length, 0); }
    finally { delete globalThis.customerSyncSettingsTest; }
  }
  const writes = fixture();
  globalThis.customerSyncSettingsTest.requireWorkspaceAdmin = async () => { throw new Error('workspace_admin_required'); };
  try {
    await assert.rejects(module.readCustomerSyncSettings(), /workspace_admin_required/);
    assert.equal(writes.length, 0);
  } finally { delete globalThis.customerSyncSettingsTest; }
});
