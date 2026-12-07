import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { parseGraphqlListQuery } from './helpers/graphql-mock.mjs';

const ports = {
  'erp-context.js': `export const connectionContext = () => globalThis.preprojectTest.connectionContext();`,
  'erp-api.js': `export const createCurrentUserErp = () => globalThis.preprojectTest.createCurrentUserErp();`,
  'customer-mapping.js': `export const findCustomerSet = (...args) => globalThis.preprojectTest.findCustomerSet(...args);`,
  'personnel.js': `export const resolvePersonnel = (...args) => globalThis.preprojectTest.resolvePersonnel(...args);`,
  'zhike-open-api.js': `export class OpenApiDataError extends Error { constructor(status) { super('not_found'); this.status = status; } }
    export const getRecord = (...args) => globalThis.preprojectTest.getRecord(...args);
    export const listLinkSets = (...args) => globalThis.preprojectTest.listLinkSets(...args);
    export const lookupLink = (...args) => globalThis.preprojectTest.lookupLink(...args);
    export const createLinkSet = (...args) => globalThis.preprojectTest.createLinkSet(...args);
    export const createLink = (...args) => globalThis.preprojectTest.createLink(...args);`,
  'preproject-config.js': `export const requirePreprojectConfig = () => globalThis.preprojectTest.config;`,
};

const bundled = await build({ entryPoints: ['src/server/preproject.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'preproject-ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /(erp-context|erp-api|customer-mapping|personnel|zhike-open-api|preproject-config)\.js$/ }, args =>
      ({ path: args.path.split('/').at(-1), namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ resolveDir: process.cwd(), contents: args.path === 'sdk'
      ? `export { compileQiqiErpSelection, queryQiqiErpList } from './tests/helpers/runtime-sdk.mjs';
         export const kv = { get: key => globalThis.preprojectTest.store.get(key),
          set: (key, value) => globalThis.preprojectTest.store.set(key, value),
          delete: key => globalThis.preprojectTest.store.delete(key) };`
      : ports[args.path] }));
  } }] });
const { saveOpportunityPreproject } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const config = { enabled: true, billTypeId: 'bill-pre', businessTypeId: 'business-pre', categoryId: 'category',
  projectProperties: 'ProjectProperties.other', ownerDeptId: 'dept', webEditTemplateId: null };
const input = { opportunityId: 'opportunity-1', name: '预立项 A',
  planStartDate: '2026-09-22', planEndDate: '2026-12-31' };

function fixture({ timeoutAfterWrite = false, timeoutWithoutWrite = false,
  businessFailure = false, status = 'BillStatus.draft' } = {}) {
  const store = new Map();
  const state = { store, config, projects: [], writes: 0, links: [], personalClientCalls: 0 };
  const projectSet = { id: 'project-set', key: 'qiqi-opportunity-preprojects', name: '企企预立项',
    ownerKind: 'app', status: 'active', localType: { kind: 'record', objectSlug: 'opportunities' },
    externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'tenant-1', externalType: 'Project' };
  globalThis.preprojectTest = {
    ...state,
    connectionContext: async () => ({ externalTenantId: 'tenant-1' }),
    findCustomerSet: async () => ({ id: 'customer-set' }),
    resolvePersonnel: async () => ({ externalId: 'user-1' }),
    getRecord: async () => ({ recordId: 'opportunity-1', displayLabel: '商机 A',
      values: { account_id: 'account-1', owner_id: 'member-1' } }),
    listLinkSets: async () => ({ items: state.projectSet ? [projectSet] : [], nextCursor: null }),
    lookupLink: async (setId, { localId }) => {
      if (setId === 'customer-set') return { setId, localId, externalId: 'customer-1' };
      const link = state.links.find(item => item.localId === localId);
      if (!link) throw Object.assign(new Error('not_found'), { status: 404 });
      return link;
    },
    createLinkSet: async () => { state.projectSet = true; return projectSet; },
    createLink: async (setId, value) => {
      const link = { setId, ...value }; state.links.push(link); return link;
    },
    createCurrentUserErp: async () => {
      state.personalClientCalls += 1;
      return globalThis.preprojectTest.client();
    },
    client: () => ({
      graphql: async body => globalThis.preprojectTest.graphql(body),
      createObject: async (objectType, payload) => globalThis.preprojectTest.createObject(objectType, payload),
    }),
    graphql: async body => {
      const request = parseGraphqlListQuery(body);
      if (request.objectType === 'Customer') {
        return { rows: [{ id: 'customer-1', name: '客户 A' }] };
      }
      const wanted = request.variables.opportunityId ?? request.variables.id;
      const rows = state.projects.filter(row => wanted === row.id || wanted === row.externalObjectId);
      return { rows };
    },
    createObject: async (objectType, payload) => {
      assert.equal(objectType, 'Project');
      assert.equal(payload.data.billStatus, 'BillStatus.draft');
      assert.equal(payload.saveAsDraft, true);
      state.writes += 1;
      if (businessFailure) throw new Error('qiqi_business_failed');
      if (!timeoutWithoutWrite) state.projects.push({ id: 'project-1', ...payload.data, billStatus: status });
      if (timeoutAfterWrite || timeoutWithoutWrite) throw new Error('qiqi_timeout');
      return { id: 'project-1' };
    },
  };
  return state;
}

test('普通成员以当前企企个人身份一次提交一个 Project 草稿并建立精确 Link，重复提交复用', async () => {
  const state = fixture();
  try {
    assert.equal((await saveOpportunityPreproject(input)).billStatus, 'BillStatus.draft');
    assert.equal((await saveOpportunityPreproject(input)).id, 'project-1');
    assert.equal(state.writes, 1);
    assert.deepEqual(state.links, [{ setId: 'project-set', localId: 'opportunity-1', externalId: 'project-1' }]);
    assert.equal(state.personalClientCalls, 2);
  } finally { delete globalThis.preprojectTest; }
});

test('企企写入后响应超时只回查并关联，不再次新增', async () => {
  const state = fixture({ timeoutAfterWrite: true });
  try {
    assert.equal((await saveOpportunityPreproject(input)).id, 'project-1');
    assert.equal(state.writes, 1);
  } finally { delete globalThis.preprojectTest; }
});

test('企企结果未知时保留意图，后续提交不盲写第二次', async () => {
  const state = fixture({ timeoutWithoutWrite: true });
  try {
    await assert.rejects(saveOpportunityPreproject(input), /preproject_outcome_unknown/);
    await assert.rejects(saveOpportunityPreproject(input), /preproject_outcome_unknown/);
    assert.equal(state.writes, 1);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('企企明确拒绝写入时清理意图，修正字段后允许重新提交', async () => {
  const state = fixture({ businessFailure: true });
  try {
    await assert.rejects(saveOpportunityPreproject(input), /qiqi_business_failed/);
    assert.equal(state.store.size, 0);
    await assert.rejects(saveOpportunityPreproject(input), /qiqi_business_failed/);
    assert.equal(state.writes, 2);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('企企返回已提交的项目拒绝关联，不能把它报告成草稿', async () => {
  const state = fixture({ status: 'BillStatus.submitted' });
  try {
    await assert.rejects(saveOpportunityPreproject(input), /preproject_readback_mismatch/);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('当前人员身份不可用时零企企写入且不回退 Workspace 身份', async () => {
  const state = fixture();
  globalThis.preprojectTest.createCurrentUserErp = async () => { throw new Error('personnel_mapping_not_configured'); };
  try {
    await assert.rejects(saveOpportunityPreproject(input), /personnel_mapping_not_configured/);
    assert.equal(state.writes, 0);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('当前企企人员看不到商机关联客户时零 Project 写入', async () => {
  const state = fixture();
  const baseGraphql = globalThis.preprojectTest.graphql;
  globalThis.preprojectTest.graphql = async body => {
    const request = parseGraphqlListQuery(body);
    return request.objectType === 'Customer' ? { rows: [] } : baseGraphql(body);
  };
  try {
    await assert.rejects(saveOpportunityPreproject(input), /preproject_customer_not_visible/);
    assert.equal(state.writes, 0);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('商机客户映射缺失时不查企企 Project，也不创建 Link', async () => {
  const state = fixture();
  globalThis.preprojectTest.findCustomerSet = async () => null;
  try {
    await assert.rejects(saveOpportunityPreproject(input), /preproject_customer_mapping_missing/);
    assert.equal(state.writes, 0);
    assert.equal(state.links.length, 0);
  } finally { delete globalThis.preprojectTest; }
});

test('企企草稿已写入而智客 Link 失败时，下次只补关联不重复创建项目', async () => {
  const state = fixture();
  const createLink = globalThis.preprojectTest.createLink;
  globalThis.preprojectTest.createLink = async () => { throw new Error('link_write_failed'); };
  try {
    await assert.rejects(saveOpportunityPreproject(input), /link_write_failed/);
    assert.equal(state.writes, 1);
    globalThis.preprojectTest.createLink = createLink;
    const recovered = await saveOpportunityPreproject({ ...input, planStartDate: '', planEndDate: '' });
    assert.equal(recovered.id, 'project-1');
    assert.equal(state.writes, 1);
    assert.equal(state.links.length, 1);
  } finally { delete globalThis.preprojectTest; }
});
