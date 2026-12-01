import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const compiled = await build({ entryPoints: ['src/app/pages/customer-operations/CooperationFinance.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'private-functions', setup(plugin) {
  plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'fixture' }));
  plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
} }] });

test('同一合作切换快照批次清除旧合同、计划及 cursor，旧分页迟到不能覆盖新批次', async () => {
  let tree = emptyTree(), changeBatch, releaseOldPage;
  const calls = [], errors = [];
  const item = { key: 'account1:project:source1:org1:project1', accountId: 'account1', ref: { kind: 'project', sourceId: 'source1', recordId: 'project1' }, title: '正式合作', currency: 'CNY', amount: 300, status: null, phase: null,
    project: { recordId: 'project1', customerRecordId: 'account1', originKey: 'org1', snapshotBatchId: 'batch1', receivedAmount: 30, outstandingAmount: 270 } };
  const contract = (id, name) => ({ snapshot_key: id, entity_id: id, name, amount: 100, received: 10, outstanding: 90 });
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} }, React = modules.react, { NativeDOM } = modules['@77-zhike/app-sdk/ui'];
    new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(name => modules[name], module, module.exports);
    function FinanceFixture() {
      const [batchId, setBatchId] = React.useState('batch1');
      changeBatch = () => setBatchId('batch2');
      return React.createElement(NativeDOM, { label: '合作财务批次回归' }, React.createElement('p', null, `当前批次 ${batchId}`),
        React.createElement(module.exports.CooperationFinance, { item: { ...item, project: { ...item.project, snapshotBatchId: batchId } } }));
    }
    return { extensions: { finance: { type: 'settings', component: FinanceFixture } } };
  }, message => {
    if (message.type === 'ui_patch') tree = applyTreePatch(tree, message.patch);
    if (message.type === 'extension_error') errors.push(message);
  }, { async invokeServerFunction(entry, args) {
    assert.equal(entry, 'server/functions/read-operating-financial-detail');
    const input = args[0]; calls.push(input);
    if (input.kind === 'settlement') return { total: 1, nextCursor: null, items: [{ snapshot_key: 'old-plan', entity_id: 'old-plan', business_date: '2026-10-14', amount: 100, received: 10, outstanding: 90 }] };
    if (input.cursor) {
      await new Promise(resolve => { releaseOldPage = resolve; });
      return { total: 2, nextCursor: null, items: [contract('old-more', '旧批次下一页')] };
    }
    return { total: input.batchId === 'batch1' ? 2 : 1, nextCursor: input.batchId === 'batch1' ? 'old-cursor' : null,
      items: [contract(input.batchId === 'batch1' ? 'old-contract' : 'new-contract', input.batchId === 'batch1' ? '旧批次合同' : '新批次合同')] };
  } });
  const text = node => node ? [node.props.text ?? node.props.label ?? '', ...node.children.map(id => text(tree.nodes[id]))].join('') : '';
  const content = () => tree.roots.map(id => text(tree.nodes[id])).join(' ');
  const button = label => Object.values(tree.nodes).find(node => ['Button', 'button'].includes(node.type) && text(node).trim() === label);
  const until = async condition => { const deadline = Date.now() + 2000; while (!condition() && Date.now() < deadline) await setTimeout(5); assert.ok(condition(), '财务明细未进入预期状态'); };
  const click = label => { const node = button(label); assert.ok(node, `缺少操作：${label}`); return guest.dispatch('finance', node.props.onClick.callbackId, [], label); };
  try {
    guest.mount('finance', 'finance'); await until(() => button('展开本项合同'));
    await click('展开本项合同'); await until(() => content().includes('旧批次合同'));
    await click('展开收款计划'); await until(() => content().includes('2026-10-14'));
    await click('更多合同'); await until(() => releaseOldPage);
    changeBatch(); await until(() => content().includes('当前批次 batch2'));
    assert.ok(!content().includes('旧批次合同'), '批次变化必须清除旧合同和分页状态');
    assert.ok(!content().includes('2026-10-14'), '子级收款计划不能沿用旧批次');
    assert.ok(button('展开本项合同'));
    releaseOldPage(); await setTimeout(40);
    assert.ok(!content().includes('旧批次下一页'), '旧批次迟到响应不能恢复旧资料');
    await click('展开本项合同'); await until(() => content().includes('新批次合同'));
    assert.equal(calls.at(-1).batchId, 'batch2');
    assert.equal(calls.at(-1).cursor, undefined, '新批次必须从第一页读取');
    assert.deepEqual(calls.map(call => [call.batchId, call.kind, call.cursor ?? null, call.contractId ?? null]),
      [['batch1', 'contract', null, null], ['batch1', 'settlement', null, 'old-contract'], ['batch1', 'contract', 'old-cursor', null], ['batch2', 'contract', null, null]]);
    assert.deepEqual(errors, []);
  } finally { releaseOldPage?.(); guest.unmount('finance'); }
});
