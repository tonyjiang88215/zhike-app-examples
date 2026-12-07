import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { parseGraphqlListQuery } from './helpers/graphql-mock.mjs';

const bundled = await build({ entryPoints: ['src/server/erp/customer-sync-options.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /erp-api\.js$/ }, () => ({ path: 'erp', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ resolveDir: process.cwd(), contents: args.path === 'sdk'
      ? `export { compileQiqiErpSelection, queryQiqiErpList } from './tests/helpers/runtime-sdk.mjs'; export const requireWorkspaceAdmin = () => globalThis.customerSyncOptionsTest.admin();`
      : `export const getWorkspaceErp = () => ({ graphql: body => globalThis.customerSyncOptionsTest.graphql(body) });` }));
  } }] });
const { readCustomerCategoryOptions } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

function fixture() {
  const requests = [];
  globalThis.customerSyncOptionsTest = {
    admin: async () => {},
    graphql: async body => {
      const payload = parseGraphqlListQuery(body);
      requests.push(payload);
      return { rows: [{ id: 'category-1', code: 'A001', name: '标准客户', isDisabled: false }] };
    },
  };
  return requests;
}

test('客户分类只从企企 CustomerCategory 标准对象读取', async () => {
  const requests = fixture();
  try {
    const value = await readCustomerCategoryOptions({ query: " 标'准 " });
    assert.deepEqual(value.items, [{ value: 'A001', label: '标准客户（A001）' }]);
    assert.equal(requests[0].objectType, 'CustomerCategory');
    assert.equal(requests[0].criteriaStr,
      '(name like :searchPattern or code like :searchPattern) and isDisabled != true');
    assert.equal(requests[0].variables.searchPattern, "%标'准%");
  } finally { delete globalThis.customerSyncOptionsTest; }
});

test('通配输入、非法编码和非管理员均在查询前失败', async () => {
  for (const run of [
    () => readCustomerCategoryOptions({ query: '%' }),
    () => readCustomerCategoryOptions({ code: "x' or 1=1" }),
  ]) {
    const requests = fixture();
    try { await assert.rejects(run()); assert.equal(requests.length, 0); }
    finally { delete globalThis.customerSyncOptionsTest; }
  }
  const requests = fixture();
  globalThis.customerSyncOptionsTest.admin = async () => { throw new Error('workspace_admin_required'); };
  try {
    await assert.rejects(readCustomerCategoryOptions({}), /workspace_admin_required/);
    assert.equal(requests.length, 0);
  } finally { delete globalThis.customerSyncOptionsTest; }
});
