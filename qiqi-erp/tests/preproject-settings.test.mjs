import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundled = await build({ entryPoints: ['src/server/erp/preproject-config.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'sdk', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const getSetting = key => globalThis.preprojectSettingsTest.getSetting(key);
      export const setSetting = (...args) => globalThis.preprojectSettingsTest.setSetting(...args);
      export const requireWorkspaceAdmin = () => globalThis.preprojectSettingsTest.requireWorkspaceAdmin();
    ` }));
  } }] });
const module = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const valid = { enabled: true, billTypeId: 'bill-1', businessTypeId: 'business-1', categoryId: 'category-1',
  projectProperties: 'ProjectProperties.other', ownerDeptId: 'dept-1', webEditTemplateId: null };

function fixture(value = null, revision = 0) {
  const writes = [];
  globalThis.preprojectSettingsTest = {
    getSetting: async key => ({ key, value, revision }),
    setSetting: async (key, next, options) => {
      writes.push({ key, value: next, options });
      return { key, value: next, revision: revision + 1 };
    },
    requireWorkspaceAdmin: async () => {},
  };
  return writes;
}

test('新安装默认关闭，业务读取明确拒绝而不猜租户字段', async () => {
  fixture();
  try {
    assert.deepEqual((await module.readPreprojectConfig()).config, { enabled: false, billTypeId: '',
      businessTypeId: '', categoryId: '', projectProperties: '', ownerDeptId: '', webEditTemplateId: null });
    await assert.rejects(module.requirePreprojectConfig(), /preproject_disabled/);
  } finally { delete globalThis.preprojectSettingsTest; }
});

test('管理员以 revision 条件写入标准字段配置并回读', async () => {
  const writes = fixture(null, 3);
  try {
    const saved = await module.savePreprojectSettings({ config: valid, expectedRevision: 3 });
    assert.equal(saved.revision, 4);
    assert.deepEqual(saved.config, valid);
    assert.deepEqual(writes, [{ key: module.PREPROJECT_SETTING_KEY, value: valid,
      options: { expectedRevision: 3 } }]);
  } finally { delete globalThis.preprojectSettingsTest; }
});

test('开启时缺字段、非法项目属性或非法 revision 均零写入', async () => {
  for (const input of [
    { config: { ...valid, billTypeId: '' }, expectedRevision: 0 },
    { config: { ...valid, projectProperties: 'custom-value' }, expectedRevision: 0 },
    { config: valid, expectedRevision: -1 },
  ]) {
    const writes = fixture();
    try {
      await assert.rejects(module.savePreprojectSettings(input));
      assert.equal(writes.length, 0);
    } finally { delete globalThis.preprojectSettingsTest; }
  }
});

test('普通成员无法读取或修改管理配置', async () => {
  const writes = fixture(valid, 1);
  globalThis.preprojectSettingsTest.requireWorkspaceAdmin = async () => { throw new Error('workspace_admin_required'); };
  try {
    await assert.rejects(module.readPreprojectSettings(), /workspace_admin_required/);
    await assert.rejects(module.savePreprojectSettings({ config: valid, expectedRevision: 1 }), /workspace_admin_required/);
    assert.equal(writes.length, 0);
  } finally { delete globalThis.preprojectSettingsTest; }
});
