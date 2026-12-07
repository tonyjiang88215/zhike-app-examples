import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const fixtures = {
  'idempotency.js': `export const invocationLinks = (...args) => globalThis.customerAuthTest.invocationLinks(...args);`,
  'erp-api.js': `export const getWorkspaceErp = () => globalThis.customerAuthTest.workspaceErp;
    export const createWorkspaceMemberErp = (...args) => globalThis.customerAuthTest.createWorkspaceMemberErp(...args);`,
  'platform-endpoints.js': `export const ZHIKE_OPEN_API_BASE = 'https://open-api.test/v1';`,
  'zhike-api.js': `export const lookupLink = (...args) => globalThis.customerAuthTest.lookupLink(...args);`,
  'customer-links.js': `export const syncCustomerLink = (...args) => globalThis.customerAuthTest.syncCustomerLink(...args);`,
  'erp-context.js': `export const connectionContext = (...args) => globalThis.customerAuthTest.connectionContext(...args);`,
  'external-identity.js': `export const ERP_EXTERNAL_OBJECT_TYPE = { account: 'ZhikeAccount' };
    export const ERP_EXTERNAL_SYSTEM_CODE = 'zhike-qiqi-erp';`,
  'customer-sync-config.js': `export const requireCustomerSyncConfig = (...args) =>
    globalThis.customerAuthTest.requireCustomerSyncConfig(...args);`,
};

const bundled = await build({ entryPoints: ['src/server/customer.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /\.js$/ }, args => {
      const key = Object.keys(fixtures).find(candidate => args.path.endsWith(candidate));
      return key ? { path: key, namespace: 'fixture' } : null;
    });
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ resolveDir: process.cwd(), contents: args.path === 'sdk'
      ? `export { compileQiqiErpSelection, queryQiqiErpList } from './tests/helpers/runtime-sdk.mjs'; export const ZHIKE_API_TOKEN = 'installation-token';`
      : fixtures[args.path] }));
  } }] });
const { syncCustomer } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

function fixture({ personalError = null } = {}) {
  const state = { calls: [], created: null };
  const makeClient = actor => ({
    async graphql(body) {
      state.calls.push({ actor, op: 'graphql', body });
      return { rows: state.created ? [state.created] : [], total: { count: state.created ? 1 : 0 } };
    },
    async createObject(objectType, payload) {
      state.calls.push({ actor, op: 'createObject', objectType, payload });
      assert.equal(objectType, 'Customer');
      assert.equal(payload.saveAsDraft, false);
      state.created = { id: 'erp-customer-1', ...payload.data,
        ownerUserId: payload.data.ownerUserId ?? 'workspace-admin' };
      return { id: state.created.id };
    },
  });
  globalThis.customerAuthTest = {
    invocationLinks: () => ({ createLinkSet: async () => ({}), createLink: async () => ({}) }),
    workspaceErp: makeClient('workspace'),
    createWorkspaceMemberErp: async workspaceMemberId => {
      assert.equal(workspaceMemberId, 'member-owner');
      if (personalError) throw new Error(personalError);
      return { externalTenantId: 'tenant-1', authSource: 'delegated',
        mapping: { localId: workspaceMemberId, externalId: 'qiqi-salesperson' },
        erp: makeClient('personal') };
    },
    connectionContext: async () => ({ externalTenantId: 'tenant-1', externalTenantName: '企企租户' }),
    requireCustomerSyncConfig: async () => ({ customerTypeId: 'CustomerType.externalCustomer',
      customerCategoryCode: '1001' }),
    lookupLink: async () => { throw { status: 404, code: 'not_found' }; },
    syncCustomerLink: async (localId, externalTenantId, ports) => {
      assert.equal(localId, 'account-1');
      assert.equal(externalTenantId, 'tenant-1');
      let customer = await ports.findCustomer();
      if (!customer) {
        const created = await ports.createCustomer();
        customer = await ports.findCustomer(created.id);
      }
      return { erpId: customer.id, customerLink: { setId: 'set-1', linkId: 'link-1', revision: 1 } };
    },
  };
  globalThis.fetch = async url => {
    assert.equal(String(url), 'https://open-api.test/v1/objects/accounts/records/account-1');
    return Response.json({ values: { name: '个人身份同步客户', owner_id: 'member-owner' } });
  };
  return state;
}

test('有人员映射时以负责人个人 token 查询、创建和回读客户', async () => {
  const state = fixture();
  try {
    const result = await syncCustomer('account-1', 'invocation-1');
    assert.equal(result.authSource, 'delegated');
    assert.deepEqual(state.calls.map(call => call.actor), ['personal', 'personal', 'personal']);
    const add = state.calls.find(call => call.op === 'createObject');
    assert.equal(add.payload.data.ownerUserId, 'qiqi-salesperson');
  } finally {
    delete globalThis.customerAuthTest;
    delete globalThis.fetch;
  }
});

test('负责人没有人员 Link 时才降级 Workspace 管理员 token', async () => {
  const state = fixture({ personalError: 'personnel_mapping_missing' });
  try {
    const result = await syncCustomer('account-1', 'invocation-2');
    assert.equal(result.authSource, 'workspace-fallback');
    assert.equal(result.mapping, null);
    assert.deepEqual(state.calls.map(call => call.actor), ['workspace', 'workspace', 'workspace']);
    const add = state.calls.find(call => call.op === 'createObject');
    assert.equal(Object.hasOwn(add.payload.data, 'ownerUserId'), false);
  } finally {
    delete globalThis.customerAuthTest;
    delete globalThis.fetch;
  }
});

test('映射配置损坏或个人身份失败不得静默回退管理员 token', async () => {
  for (const personalError of ['personnel_mapping_not_configured', 'qiqi_personal_identity_ineligible',
    'qiqi_personal_token_exchange_forbidden']) {
    const state = fixture({ personalError });
    try {
      await assert.rejects(syncCustomer('account-1', 'invocation-3'), new RegExp(personalError));
      assert.equal(state.calls.length, 0);
    } finally {
      delete globalThis.customerAuthTest;
      delete globalThis.fetch;
    }
  }
});
