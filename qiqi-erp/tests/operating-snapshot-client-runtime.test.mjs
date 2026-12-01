import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const compiled = await build({ entryPoints: ['src/app/operating-snapshot-settings.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'private-functions', setup(plugin) {
  plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'fixture' }));
  plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
} }] });

test('维护按钮及时结束事件，逐步更新由 View 承载；未核验完成不提示启用', async () => {
  let tree = emptyTree(), releaseStep, dispatch;
  const calls = [], errors = [];
  const state = { sourceId: 'source1', publishedAt: null, customerCount: 0, revision: 1, refresh: null };
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(name => modules[name], module, module.exports);
    return { extensions: { settings: { type: 'settings', component: module.exports.OperatingSnapshotSettings } } };
  }, message => {
    if (message.type === 'ui_patch') tree = applyTreePatch(tree, message.patch);
    if (message.type === 'extension_error') errors.push(message);
  }, { async invokeServerFunction(entry, args) {
    calls.push({ entry, args });
    if (entry.endsWith('read-operating-snapshot-maintenance')) return structuredClone(state);
    if (args[0].action === 'begin') {
      state.refresh = { id: 'run1', phase: 'collect', status: 'running', total: 27, completed: 0, busy: false };
      return structuredClone(state);
    }
    assert.equal(args[0].action, 'continue');
    await new Promise(resolve => { releaseStep = resolve; });
    state.refresh.status = 'complete'; state.refresh.phase = 'verify'; state.refresh.completed = 27;
    state.publishedAt = '2026-10-13T08:00:00.000Z'; state.customerCount = 27;
    return structuredClone(state);
  } });
  const text = node => node ? [node.props.text ?? node.props.label ?? '', ...node.children.map(id => text(tree.nodes[id]))].join('') : '';
  const button = label => Object.values(tree.nodes).find(node => node.type === 'Button' && text(node).includes(label));
  const until = async condition => { const deadline = Date.now() + 2000; while (!condition() && Date.now() < deadline) await setTimeout(5); assert.ok(condition()); };
  try {
    guest.mount('maintenance', 'settings'); await until(() => button('高级维护'));
    await guest.dispatch('maintenance', button('高级维护').props.onClick.callbackId, [], 'expand');
    await until(() => button('全量更新经营快照'));
    let acknowledged = false;
    dispatch = guest.dispatch('maintenance', button('全量更新经营快照').props.onClick.callbackId, [], 'refresh').then(() => { acknowledged = true; });
    await until(() => releaseStep); await setTimeout(40);
    assert.equal(acknowledged, true, '不能把整个采集与核验循环挂在有期限的按钮事件上');
    assert.equal(Object.values(tree.nodes).some(node => text(node).includes('新快照已启用')), false);
    releaseStep(); await dispatch;
    await until(() => Object.values(tree.nodes).some(node => text(node).includes('新快照已启用')));
    assert.equal(calls.filter(call => call.args[0]?.action === 'continue').length, 1);
    assert.deepEqual(errors, []);
  } finally { releaseStep?.(); await dispatch?.catch(() => {}); guest.unmount('maintenance'); }
});
