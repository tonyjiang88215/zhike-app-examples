import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundled = await build({ entryPoints: ['src/server/erp/preproject-options.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /erp-api\.js$/ }, () => ({ path: 'erp', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'sdk'
      ? `export const requireWorkspaceAdmin = () => globalThis.preprojectOptionsTest.admin();`
      : `export const erp = (...args) => globalThis.preprojectOptionsTest.erp(...args);` }));
  } }] });
const { readPreprojectOptions } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

function fixture() {
  const requests = [];
  globalThis.preprojectOptionsTest = {
    admin: async () => {},
    erp: async (path, payload) => { requests.push({ path, payload }); return { data: { list: [
      { id: 'value-1', code: 'V001', name: '标准值', isDisabled: false },
    ] } }; },
  };
  return requests;
}

test('管理员只从企企标准对象读取可选值，Project 单据类型限定对象类型', async () => {
  const requests = fixture();
  try {
    const value = await readPreprojectOptions({ kind: 'billType', query: " 预'立项 " });
    assert.deepEqual(value.items, [{ value: 'value-1', label: '标准值（V001）' }]);
    assert.equal(requests[0].path, '/v2/list');
    assert.equal(requests[0].payload.objectType, 'BillType');
    assert.equal(requests[0].payload.criteriaStr,
      "objectType = 'Project' and (name like '%预''立项%' or code like '%预''立项%') and isDisabled != true");
  } finally { delete globalThis.preprojectOptionsTest; }
});

test('业务类型从所选 BillType 的标准 businessTypes 子表读取，不访问受限 BusinessType 对象', async () => {
  const requests = fixture();
  globalThis.preprojectOptionsTest.erp = async (path, payload) => {
    requests.push({ path, payload });
    return { data: { list: [{ id: 'bill-1', businessTypes: [
      { businessTypeId: 'type-1', businessType: { id: 'type-1', code: 'PM80', name: '预立项' } },
    ] }] } };
  };
  try {
    const value = await readPreprojectOptions({ kind: 'businessType', billTypeId: 'bill-1', query: '预立项' });
    assert.deepEqual(value.items, [{ value: 'type-1', label: '预立项（PM80）' }]);
    assert.equal(requests[0].payload.objectType, 'BillType');
    assert.deepEqual(requests[0].payload.fields, ['id', { fieldName: 'businessTypes', fields: [
      'businessTypeId', { fieldName: 'businessType', fields: ['id', 'code', 'name'] },
    ] }]);
    assert.equal(requests[0].payload.criteriaStr, "id = 'bill-1' and isDisabled != true");
  } finally { delete globalThis.preprojectOptionsTest; }
});

test('尚未选择单据类型时业务类型不访问企企', async () => {
  const requests = fixture();
  try {
    assert.deepEqual(await readPreprojectOptions({ kind: 'businessType' }), { items: [], nextCursor: null });
    assert.equal(requests.length, 0);
  } finally { delete globalThis.preprojectOptionsTest; }
});

test('非法类型、通配输入、错误回读和非管理员都零查询或明确失败', async () => {
  for (const run of [
    () => readPreprojectOptions({ kind: 'unknown' }),
    () => readPreprojectOptions({ kind: 'category', query: '%' }),
    () => readPreprojectOptions({ kind: 'department', id: "x' or 1=1" }),
  ]) {
    const requests = fixture();
    try { await assert.rejects(run()); assert.equal(requests.length, 0); }
    finally { delete globalThis.preprojectOptionsTest; }
  }
  const requests = fixture();
  globalThis.preprojectOptionsTest.admin = async () => { throw new Error('workspace_admin_required'); };
  try {
    await assert.rejects(readPreprojectOptions({ kind: 'category' }), /workspace_admin_required/);
    assert.equal(requests.length, 0);
  } finally { delete globalThis.preprojectOptionsTest; }
});
