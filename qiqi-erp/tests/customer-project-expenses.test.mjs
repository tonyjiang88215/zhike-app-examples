import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { parseGraphqlListQuery } from './helpers/graphql-mock.mjs';

const bundle = await build({ entryPoints: ['src/server/functions/read-customer-project-expenses.server.ts'],
  bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'customer-expense-ports', setup(p) {
    p.onResolve({ filter: /business-view\.js$/ }, () => ({ path: 'business', namespace: 'fixture' }));
    p.onResolve({ filter: /erp-api\.js$/ }, () => ({ path: 'erp', namespace: 'fixture' }));
    p.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'business'
      ? 'export const readCustomerBusinessView = id => globalThis.customerExpenseTest.read(id);'
      : 'export const createCurrentUserErp = () => globalThis.customerExpenseTest.erp();' }));
  } }] });
const { default: readExpenses } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const view = () => ({ recordId: 'account-a', dataVisibility: 'visible',
  contracts: [{ projectId: 'p-a', projectName: '项目甲', projectCode: 'XM-A' },
    { projectId: 'p-a', projectName: '项目甲', projectCode: 'XM-A' },
    { projectId: 'p-b', projectName: '', projectCode: 'XM-B' }] });
const document = (project, index, currency = 'CNY', status = 'effective') => ({ id: `doc-${project}-${index}`,
  code: `BX-${index}`, billTypeId: null, billStatus: `BillStatus.${status}`, businessDate: '2026-10-12',
  currency: { code: currency }, reimburseItems: [{ id: `${project}-${index}`, projectId: project,
    reimburseId: `doc-${project}-${index}`, costId: null, originAmount: '0.10', description: '' }] });

test('真实函数入口按获权客户的合同项目去重查询，完整翻页，币种及生效状态分开', async () => {
  const calls = [];
  globalThis.customerExpenseTest = { read: async id => { assert.equal(id, 'account-a'); return view(); },
    erp: async () => ({ async graphql(body) {
      const args = parseGraphqlListQuery(body);
      calls.push(args); assert.equal(args.objectType, 'Reimburse');
      const id = args.variables.projectId;
      const docs = id === 'p-a' ? Array.from({ length: 101 }, (_, i) => document(id, i))
        : [document(id, 1, 'USD'), document(id, 2, 'USD', 'submitted')];
      return { rows: docs.slice(args.firstResult, args.firstResult + args.maxResult), total: { count: docs.length } };
    } }) };
  try {
    const result = await readExpenses({ object: 'accounts', recordId: 'account-a' });
    assert.equal(result.status, 'ready'); assert.equal(result.projects.length, 2); assert.equal(calls.length, 3);
    assert.equal(result.projects[0].totals[0].effectiveAmount, 10.1);
    assert.deepEqual(result.projects[1].totals, [{ currencyCode: 'USD', effectiveAmount: 0.1, pendingAmount: 0.1 }]);
    assert.equal(result.projects[1].label, 'XM-B');
    assert.ok(calls.every(c => !JSON.stringify(c).includes('account-a')));
    assert.equal(result.coverage, 'project-reimbursements-only');
    assert.ok(!Object.hasOwn(result, 'profit'));
  } finally { delete globalThis.customerExpenseTest; }
});

test('失权、不可见、非法输入与无项目不能启动费用读取或回退管理员', async () => {
  let calls = 0;
  globalThis.customerExpenseTest = { read: async () => { throw new Error('record_not_found'); },
    erp: async () => { calls++; throw new Error('must-not-query'); } };
  try {
    await assert.rejects(readExpenses({ object: 'accounts', recordId: 'account-a' }), /record_not_found/);
    await assert.rejects(readExpenses({ object: 'accounts', recordId: "bad' or 1=1" }), /record_id_invalid/);
    await assert.rejects(readExpenses({ object: 'opportunities', recordId: 'account-a' }), /business_view_object_unsupported/);
    globalThis.customerExpenseTest.read = async () => ({ ...view(), dataVisibility: 'not-visible' });
    assert.equal((await readExpenses({ object: 'accounts', recordId: 'account-a' })).status, 'not-visible');
    globalThis.customerExpenseTest.read = async () => ({ ...view(), contracts: [] });
    assert.equal((await readExpenses({ object: 'accounts', recordId: 'account-a' })).projects.length, 0);
    assert.equal(calls, 0);
  } finally { delete globalThis.customerExpenseTest; }
});

test('分页缺失、混入其他项目、当前个人授权失败均拒绝部分合计', async () => {
  const read = async () => ({ ...view(), contracts: [view().contracts[0]] });
  globalThis.customerExpenseTest = { read, erp: async () => ({ async graphql() { return { rows: [], total: { count: 1 } }; } }) };
  try {
    await assert.rejects(readExpenses({ object: 'accounts', recordId: 'account-a' }), /customer_cost_page_invalid/);
    globalThis.customerExpenseTest.erp = async () => ({ async graphql() { return { rows: [document('p-other', 1)], total: { count: 1 } }; } });
    await assert.rejects(readExpenses({ object: 'accounts', recordId: 'account-a' }), /project_cost_scope_mismatch/);
    globalThis.customerExpenseTest.erp = async () => { throw new Error('personnel_mapping_missing'); };
    await assert.rejects(readExpenses({ object: 'accounts', recordId: 'account-a' }), /personnel_mapping_missing/);
  } finally { delete globalThis.customerExpenseTest; }
});
