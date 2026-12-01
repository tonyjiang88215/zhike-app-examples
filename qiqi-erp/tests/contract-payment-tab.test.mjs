import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';

const bundle = await build({
  entryPoints: ['src/app/extensions/qiqi-contract-payment-tab/extension.tsx'],
  bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016',
  external: ['react', '@77-zhike/app-sdk/*'],
  loader: { '.css': 'text' },
  jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } },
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

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
};
async function fixture({ recordId = '01M4CUSTOMER000000000000001', note = '', accountName = '完整快照客户', contractAmount = 100 } = {}) {
  const value = {
    recordId, dataVisibility: 'visible', accountName, asOfDate: '2026-10-10',
    source: 'qiqi', sourceLabel: '企企 ERP', erpCustomerId: 'ERP-1', erpCustomerName: accountName,
    mappingStatus: 'mapped', mappingLabel: '已映射', currencyLabel: '人民币',
    currencyCode: 'CNY', risk: 'healthy', riskLabel: '正常', contractCount: 51, projectCount: 0,
    contractAmount: contractAmount * 51, invoicedAmount: 2550, receivedAmount: 2040, outstandingAmount: (contractAmount - 40) * 51,
    overdueAmount: 0, nextCollectionDate: '2027-01-01', note,
    contracts: Array.from({ length: 51 }, (_, index) => ({
      kind: 'contract', id: `contract-${index}`, code: `HT-${index}`, name: `合同${index}`,
      projectId: null, projectBillTypeId: null, projectCode: null, projectName: '', billTypeId: null,
      contractAmount, invoicedAmount: 50, receivedAmount: 40,
      outstandingAmount: contractAmount - 40, overdueAmount: 0, dueDate: '2027-01-01', status: '回款中',
    })),
  };
  const calls = [], errors = [], reads = [];
  let tree = emptyTree();
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} };
    new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(
      name => modules[name], module, module.exports,
    );
    return { extensions: { contracts: module.exports.default } };
  }, message => {
    if (message.type !== 'ui_patch') return;
    try { tree = applyTreePatch(tree, message.patch); } catch (error) { errors.push(error); }
  }, {
    currentUser: { workspaceMemberId: 'member-1' },
    invokeServerFunction: async (entryKey, args) => { reads.push({ entryKey, args }); return value; },
    invokeHost(operation, input) {
      calls.push({ operation, input });
      return null;
    },
  });
  guest.mount('view', 'contracts', { object: 'accounts', recordId });
  await settle();
  const contractsTab = Object.values(tree.nodes).find(node => node.type === 'button'
    && node.children.some(id => tree.nodes[id]?.props.text === '合同与回款'));
  assert.ok(contractsTab);
  await guest.dispatch('view', contractsTab.props.onClick.callbackId, [], 'contracts-tab');
  await settle();
  return { value, calls, errors, reads, tree: () => tree, async refresh() {
    const button = Object.values(tree.nodes).find(node => node.type === 'button' && node.props['aria-label'] === '刷新客户经营');
    assert.ok(button, '保留刷新经营数据的入口');
    try { await guest.dispatch('view', button.props.onClick.callbackId, [], 'refresh'); } catch (error) {
      // 刷新进入loading后会替换原按钮；只接受已被确实撤销的旧callback。
      if (error.message !== 'runtime_callback_expired') throw error;
      assert.ok(!Object.values(tree.nodes).some(node => node.id === button.id && node.props.onClick?.callbackId === button.props.onClick.callbackId));
    }
    await settle();
  }, dispose: () => guest.unmount('view') };
}

test('客户经营Tab保留合同数据和刷新，移除问智客及Host调用入口', async () => {
  const f = await fixture();
  try {
    const hasAssistant = () => Object.values(f.tree().nodes).some(node => ['Button', 'button'].includes(node.type)
      && node.children.some(id => f.tree().nodes[id]?.props.text === '问智客'));
    assert.equal(hasAssistant(), false);
    assert.ok(Object.values(f.tree().nodes).some(node => node.type === 'TextValue' && node.props.text === '合同0'));
    const initialReads = f.reads.length;
    await f.refresh(); assert.ok(f.reads.length > initialReads);
    assert.equal(hasAssistant(), false); assert.deepEqual(f.calls, []); assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});
