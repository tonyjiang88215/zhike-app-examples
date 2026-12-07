import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

async function bundle(entry, plugin) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: plugin ? [plugin] : [] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
const { createProjectCostData } = await bundle('src/server/project-cost-data.ts');
function document(id, status = 'effective', amount = 1111, currency = 'CNY', categoryId = 'category-a') {
  return { id, code: `EX-${id}`, billTypeId: 'reimburse-type', billStatus: `BillStatus.${status}`, businessDate: 1790697600000,
    currency: { code: currency }, reimburseItems: [{ id: `${id}-item`, projectId: 'project-a', reimburseId: id,
      originAmount: amount, description: '差旅', costId: categoryId,
      cost: { id: categoryId, code: '4001', name: '销售费用' } }] };
}
test('报销明细按精确项目归集，分类与币种隔离，待审批不计入已生效成本', () => {
  const first = document('doc-a', 'effective', '0.10');
  first.reimburseItems.push({ projectId: 'project-other', originAmount: 99999 });
  const result = createProjectCostData([first, document('doc-b', 'closed', '0.20'),
    document('doc-c', 'submitted', 1111), document('doc-d', 'draft', 2222),
    document('doc-e', 'aborted', 3333), document('doc-f', 'effective', 10, 'USD'),
    document('doc-g', 'effective', -0.1, 'CNY', 'category-b')], 'project-a');
  assert.deepEqual(result.totals, [{ currencyCode: 'CNY', effectiveAmount: 0.2, pendingAmount: 1111 },
    { currencyCode: 'USD', effectiveAmount: 10, pendingAmount: 0 }]);
  assert.equal(result.categories.length, 3, '同名分类按 id 分组，不能合并不同币种');
  assert.equal(result.details.length, 7);
  assert.equal(result.excludedCount, 2);
  assert.equal(result.documentCount, 7);
  assert.equal(result.details[0].businessDate, '2026-09-30');
  assert.equal(result.details[0].billTypeId, 'reimburse-type');
  assert.equal(result.details.find(item => item.documentId === 'doc-c').statusLabel, '已提交');
});
test('空结果和无分类费用正确处理，金额缺失/重复/越权混入/未知状态拒绝而不是显示零', () => {
  assert.deepEqual(createProjectCostData([], 'project-a'), { totals: [], categories: [], details: [], documentCount: 0, excludedCount: 0 });
  const uncategorized = document('uncat');
  uncategorized.reimburseItems[0].costId = null;
  delete uncategorized.reimburseItems[0].cost;
  assert.equal(createProjectCostData([uncategorized], 'project-a').categories[0].categoryName, '未分类');
  for (const mutate of [row => delete row.reimburseItems[0].originAmount,
    row => row.reimburseItems[0].originAmount = 'not-money', row => row.billStatus = 'BillStatus.unknown',
    row => row.reimburseItems[0].reimburseId = 'wrong', row => row.reimburseItems[0].cost.id = 'wrong',
    row => row.reimburseItems = null, row => row.billTypeId = '../invalid']) {
    const row = document('invalid'); mutate(row);
    assert.throws(() => createProjectCostData([row], 'project-a'), /project_cost_data_invalid/);
  }
  const other = document('other'); other.reimburseItems[0].projectId = 'another-project';
  assert.throws(() => createProjectCostData([other], 'project-a'), /project_cost_scope_mismatch/);
  assert.throws(() => createProjectCostData([document('dup'), document('dup')], 'project-a'), /project_cost_data_invalid/);
  const withoutType = document('without-type'); delete withoutType.billTypeId;
  assert.equal(createProjectCostData([withoutType], 'project-a').details[0].billTypeId, null);
});

const { default: readCost } = await bundle('src/server/functions/read-opportunity-project-cost.server.ts', {
  name: 'project-cost-ports', setup(plugin) {
    plugin.onResolve({ filter: /preproject\.js$/ }, () => ({ path: 'context', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents:
      'export const readOpportunityProjectContext = (...args) => globalThis.projectCostTest.context(...args);' }));
  },
});
test('费用查询复用当前个人身份、按项目过滤并完整翻页，未关联时零费用请求', async () => {
  let calls = 0;
  const rows = Array.from({ length: 101 }, (_, i) => document(`doc-${i}`, 'effective', 1));
  globalThis.projectCostTest = { context: async id => ({ snapshot: { opportunityId: id, project: { id: 'project-a' } },
    request: { async graphql(body) {
      calls++;
      const { parseGraphqlListQuery } = await import('./helpers/graphql-mock.mjs');
      const input = parseGraphqlListQuery(body);
      assert.equal(input.objectType, 'Reimburse');
      assert.equal(input.criteriaStr, 'reimburseItems.projectId = :projectId');
      assert.equal(input.variables.projectId, 'project-a');
      assert.equal(input.fields.includes('billTypeId'), true);
      assert.equal(input.fields.find(field => field.fieldName === 'reimburseItems').fields.includes('originAmount'), true);
      return { rows: rows.slice(input.firstResult, input.firstResult + input.maxResult), total: { count: rows.length } };
    } } }) };
  try {
    assert.equal((await readCost({ object: 'opportunities', recordId: 'opportunity-a' })).totals[0].effectiveAmount, 101);
    assert.equal(calls, 2);
    globalThis.projectCostTest.context = async () => ({ snapshot: { project: null }, request: { graphql: () => { throw new Error('must not query'); } } });
    assert.equal((await readCost({ object: 'opportunities', recordId: 'unlinked' })).details.length, 0);
    globalThis.projectCostTest.context = async () => { throw new Error('personnel_mapping_not_configured'); };
    await assert.rejects(readCost({ object: 'opportunities', recordId: 'no-personal-user' }), /personnel_mapping_not_configured/);
    assert.equal(calls, 2, '个人身份失败不能降级查询 workspace 数据');
  } finally { delete globalThis.projectCostTest; }
});
test('接口错误、分页变化、超上限及不完整结果全部拒绝，不能展示部分合计', async () => {
  try {
    for (const response of [{ rows: [], total: { count: 1 } },
      { rows: [document('extra')], total: { count: 0 } },
      { rows: [], total: { count: 501 } }, { rows: [], total: { count: '0' } }]) {
      globalThis.projectCostTest = { context: async () => ({ snapshot: { project: { id: 'project-a' } }, request: { graphql: async () => response } }) };
      await assert.rejects(readCost({ object: 'opportunities', recordId: 'opportunity-a' }), /project_cost_(page_invalid|limit_exceeded)/);
    }
    globalThis.projectCostTest.context = async () => ({ snapshot: { project: { id: 'project-a' } }, request: { graphql: async () => { throw new Error('qiqi_business_error'); } } });
    await assert.rejects(readCost({ object: 'opportunities', recordId: 'opportunity-a' }), /qiqi_business_error/);
  } finally { delete globalThis.projectCostTest; }
});

const { readProjectCostSnapshot, subscribeProjectCostSnapshot } = await bundle('src/app/project-cost-query.ts', {
  name: 'project-cost-query-ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/client$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /read-opportunity-project-cost\.server$/ }, () => ({ path: 'cost', namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'sdk'
      ? 'export const getCurrentUser = () => globalThis.projectCostQueryTest.user;'
      : 'export default input => globalThis.projectCostQueryTest.read(input);' }));
  },
});
test('Widget/Section/Tab 合并请求并隔离个人缓存，刷新及失败后可重试', async () => {
  let reads = 0;
  globalThis.projectCostQueryTest = { user: { workspaceMemberId: 'member-a' }, read: async () => ({ reads: ++reads }) };
  const input = { object: 'opportunities', recordId: 'cache-a' };
  try {
    const result = await Promise.all([readProjectCostSnapshot(input), readProjectCostSnapshot(input), readProjectCostSnapshot(input)]);
    assert.equal(result[0], result[1]); assert.equal(reads, 1);
    assert.equal(await readProjectCostSnapshot(input), result[0]);
    globalThis.projectCostQueryTest.user.workspaceMemberId = 'member-b';
    assert.equal((await readProjectCostSnapshot(input)).reads, 2);
    assert.equal((await readProjectCostSnapshot({ ...input, forceRefresh: true })).reads, 3);
    globalThis.projectCostQueryTest.read = async () => { throw new Error('failed'); };
    await assert.rejects(readProjectCostSnapshot({ ...input, forceRefresh: true }), /failed/);
    globalThis.projectCostQueryTest.read = async () => ({ reads: ++reads });
    assert.equal((await readProjectCostSnapshot(input)).reads, 4);
  } finally { delete globalThis.projectCostQueryTest; }
});
test('刷新结果通知同身份的组件，旧查询晚到不能覆盖新缓存；不同成员不收到通知', async () => {
  let completeOld;
  const events = [];
  globalThis.projectCostQueryTest = { user: { workspaceMemberId: 'race-member-a' },
    read: () => new Promise(resolve => { completeOld = resolve; }) };
  const input = { object: 'opportunities', recordId: 'cache-race' };
  const unsubscribe = subscribeProjectCostSnapshot(input, event => events.push(event));
  const old = readProjectCostSnapshot(input);
  try {
    globalThis.projectCostQueryTest.read = async () => ({ version: 'new' });
    await readProjectCostSnapshot({ ...input, forceRefresh: true });
    completeOld({ version: 'old' }); await old;
    assert.deepEqual(events, [{ value: { version: 'new' } }]);
    assert.equal((await readProjectCostSnapshot(input)).version, 'new');
    globalThis.projectCostQueryTest.user.workspaceMemberId = 'race-member-b';
    await readProjectCostSnapshot(input);
    assert.equal(events.length, 1);
  } finally { unsubscribe(); delete globalThis.projectCostQueryTest; }
});
