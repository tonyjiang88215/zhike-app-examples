import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const bundle = await build({
  entryPoints: ['src/app/customer-sync-setup-dialog.tsx'], bundle: true, write: false,
  format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'],
  // 此 fixture 通过 Guest 的 React.createElement 挂载，不继承项目的 JSX 自动运行时。
  jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } },
  // 与客户端 Toolchain 一致：await 延续由 Guest 的 OwnedPromise 保留来源。
  banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" },
  plugins: [{ name: 'server-functions', setup(plugin) {
    plugin.onResolve({ filter: /\.server$/ }, args => ({
      path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'fixture',
    }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: `
      import { invokeServerFunction } from '@77-zhike/app-sdk/runtime';
      export default (...args) => invokeServerFunction('server/functions/${args.path}', args);
    ` }));
  } }],
});

async function dialogFixture({ readFails = false, setupFails = false } = {}) {
  const calls = [], errors = [], trees = new Map();
  let dialog, completed = 0;
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} };
    new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(
      name => modules[name], module, module.exports,
    );
    return { extensions: { open: { type: 'record-action', onTrigger() {
      void modules['@77-zhike/app-sdk/client'].showDialog({ title: '启用客户同步',
        Dialog: props => modules.react.createElement(module.exports.CustomerSyncSetupDialog,
          { ...props, onComplete: () => { completed += 1; } }),
      }).catch(error => errors.push(error));
    } } } };
  }, message => {
    if (message.type !== 'ui_patch') return;
    try { trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch)); }
    catch (error) { errors.push(error); }
  }, {
    invokeHost(operation, input) {
      calls.push({ operation, input });
      if (operation === 'showDialog') dialog = input;
      return null;
    },
    async invokeServerFunction(entry, args) {
      calls.push({ entry, args });
      if (entry.endsWith('/read-customer-sync-settings')) {
        if (readFails) throw new Error('workspace_admin_required');
        return { config: { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: '001' }, revision: 2 };
      }
      if (entry.endsWith('/save-customer-sync-settings')) return { config: args[0].config, revision: 3 };
      if (entry.endsWith('/setup-sync') && setupFails) throw new Error('customer_sync_setup_failed');
      return { ready: true };
    },
  });
  await guest.trigger('open', {}, 'open-request');
  guest.mountDialog('dialog-view', 'open', dialog.contentId);
  for (let i = 0; i < 10; i += 1) await new Promise(resolve => setImmediate(resolve));
  const nodes = () => Object.values(trees.get('dialog-view')?.nodes ?? {});
  return { guest, calls, errors, nodes, completed: () => completed,
    dispose() { guest.closeDialog(dialog.contentId); guest.unmount('dialog-view'); },
  };
}

test('分类读取后真实 Dialog 组件树仍满足 Host 合同，字段使用 Form Combobox', async () => {
  const fixture = await dialogFixture();
  try {
    assert.deepEqual(fixture.errors.map(error => error.message), []);
    const form = fixture.nodes().find(node => node.type === 'Form');
    assert.ok(form);
    assert.equal(form.props.initialValues.categoryCode, '001');
    assert.equal(fixture.nodes().filter(node => node.type === 'Combobox').length, 1);
    assert.equal(fixture.nodes().some(node => node.type === 'LookupCell'), false);
    assert.equal(fixture.calls.some(call => call.entry?.endsWith('/setup-sync')), false);
  } finally { fixture.dispose(); }
});

test('显式提交使用分类值和 revision，保存完成后才启用同步并关闭', async () => {
  const fixture = await dialogFixture();
  try {
    const form = fixture.nodes().find(node => node.type === 'Form');
    assert.ok(form);
    await fixture.guest.dispatch('dialog-view', form.props.onSubmit.callbackId, [{ categoryCode: '002' }], 'save-request');
    const saved = fixture.calls.find(call => call.entry?.endsWith('/save-customer-sync-settings'));
    assert.deepEqual(saved.args, [{ config: { customerTypeId: 'CustomerType.externalCustomer', customerCategoryCode: '002' }, expectedRevision: 2 }]);
    assert.ok(fixture.calls.findIndex(call => call.entry?.endsWith('/setup-sync')) > fixture.calls.indexOf(saved));
    assert.equal(fixture.completed(), 1);
    assert.equal(fixture.calls.filter(call => call.operation === 'closeDialog').length, 1);
    assert.deepEqual(fixture.errors, []);
  } finally { fixture.dispose(); }
});

test('启用失败保留弹窗，重复显式提交使用已保存的最新 revision', async () => {
  const fixture = await dialogFixture({ setupFails: true });
  try {
    for (const revision of [2, 3]) {
      const form = fixture.nodes().find(node => node.type === 'Form');
      assert.ok(form);
      const result = await fixture.guest.dispatch('dialog-view', form.props.onSubmit.callbackId, [{ categoryCode: '002' }], `save-${revision}`);
      assert.equal(result.ok, false);
      assert.equal(fixture.calls.filter(call => call.entry?.endsWith('/save-customer-sync-settings')).at(-1).args[0].expectedRevision, revision);
      for (let i = 0; i < 10; i += 1) await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(fixture.completed(), 0);
    assert.equal(fixture.calls.some(call => call.operation === 'closeDialog'), false);
    assert.deepEqual(fixture.errors, []);
  } finally { fixture.dispose(); }
});
