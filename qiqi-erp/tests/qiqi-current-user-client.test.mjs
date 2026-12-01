import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const fixtures = {
  'qiqi-openapi/index.js': `export const createQiqiClient = options => ({
    request: (path, payload) => globalThis.currentUserClientTest.request(options.getAccessToken(), path, payload),
    readTenantIdentity: token => globalThis.currentUserClientTest.identity(token ?? options.getAccessToken()),
    readTenantRoutingIdentity: token => globalThis.currentUserClientTest.identity(token ?? options.getAccessToken()),
    readUserIdentity: token => globalThis.currentUserClientTest.identity(token ?? options.getAccessToken()),
  });`,
  'directory.js': `export const createDirectory = options => ({
    getLoginPerson: id => globalThis.currentUserClientTest.person(options.getToken(), id),
  });`,
  'personal-token-exchange.js': `export const exchangeQiqiPersonalToken = input =>
    globalThis.currentUserClientTest.exchange(input);
    export const exchangeQiqiUserCode = input => globalThis.currentUserClientTest.exchangeCode(input);`,
  'personnel.js': `export const resolvePersonnel = (...args) => globalThis.currentUserClientTest.mapping(...args);`,
  'zhike-open-api.js': `export const listLinkSets = () => {}; export const lookupLink = () => {};`,
};

const bundled = await build({ entryPoints: ['src/server/erp-api.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'ports', setup(plugin) {
    plugin.onResolve({ filter: /@77-zhike\/app-sdk\/server$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    plugin.onResolve({ filter: /^@77-zhike\/qiqi-openapi$/ }, () => ({ path: 'qiqi-openapi/index.js', namespace: 'fixture' }));
    plugin.onResolve({ filter: /(qiqi-openapi\/index|directory|personal-token-exchange|personnel|zhike-open-api)\.js$/ }, args =>
      ({ path: args.path.includes('qiqi-openapi') ? 'qiqi-openapi/index.js' : args.path.split('/').at(-1), namespace: 'fixture' }));
    plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'sdk'
      ? `export const getCurrentUser = () => globalThis.currentUserClientTest.currentUser;
         export const getWorkspaceConnection = () => globalThis.currentUserClientTest.connection;
         export const kv = {
           get: key => globalThis.currentUserClientTest.kvGet(key),
           set: (key, value, options) => globalThis.currentUserClientTest.kvSet(key, value, options),
           delete: key => globalThis.currentUserClientTest.kvDelete(key),
         };`
      : fixtures[args.path] }));
  } }] });
const { getQiqiClientForCurrentUser, getQiqiLoginCodeForCurrentUser } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

function fixture(overrides = {}) {
  const calls = { exchanges: [], requests: [], persons: [], kvWrites: [], kvDeletes: [] };
  const cache = new Map();
  globalThis.currentUserClientTest = {
    currentUser: { workspaceMemberId: 'member-1', displayName: '销售 A', primaryEmailAddress: null, avatarUrl: null },
    connection: { id: 'connection-1', generation: '1', type: 'oauth2', protocol: 'oidc',
      value: 'workspace-token', accessToken: 'workspace-token', idToken: 'workspace-id-token' },
    identity: async token => token === 'personal-token'
      ? { externalTenantId: 'tenant-1', externalTenantName: '企企租户', externalUserId: 'user-1',
        externalClusterId: 'release-db-aws-1' }
      : { externalTenantId: 'tenant-1', externalTenantName: '企企租户', externalUserId: 'admin-user',
        externalClusterId: 'release-db-aws-1' },
    mapping: async localId => ({ setId: 'set-1', linkId: 'link-1', revision: 2,
      localId, externalId: 'user-1' }),
    person: async (token, id) => {
      assert.equal(token, 'workspace-token');
      calls.persons.push(id);
      return { id, isLoginUser: true, disabledTime: null };
    },
    exchange: async input => {
      calls.exchanges.push(input);
      return { accessToken: 'personal-token', expiresIn: 3599 };
    },
    exchangeCode: async input => ({ code: `code-for-${input.externalUserId}` }),
    request: async (token, path, payload) => { calls.requests.push({ token, path, payload }); return { ok: true }; },
    kvGet: async key => cache.get(key) ?? null,
    kvSet: async (key, value, options) => {
      calls.kvWrites.push({ key, value, options });
      cache.set(key, value);
    },
    kvDelete: async key => {
      calls.kvDeletes.push(key);
      cache.delete(key);
    },
    ...overrides,
  };
  calls.cache = cache;
  return calls;
}

test('当前成员经精确人员映射和登录资格换取个人客户端，业务请求只用个人 token', async () => {
  const calls = fixture();
  try {
    const client = await getQiqiClientForCurrentUser();
    await client.request('/v2/list', { objectType: 'Customer' });
    assert.deepEqual(calls.exchanges, [{ workspaceIdToken: 'workspace-id-token', externalUserId: 'user-1' }]);
    assert.equal(calls.requests[0].token, 'personal-token');
    assert.notEqual(calls.requests[0].token, 'workspace-token');
  } finally { delete globalThis.currentUserClientTest; }
});

test('个人 token 按 Connection 和人员 Link 版本缓存并提前 60 秒失效', async () => {
  const calls = fixture();
  try {
    await getQiqiClientForCurrentUser();
    await getQiqiClientForCurrentUser();
    assert.equal(calls.exchanges.length, 1);
    assert.deepEqual(calls.persons, ['user-1']);
    assert.equal(calls.kvWrites.length, 1);
    assert.match(calls.kvWrites[0].key, /^personal-token-v1:connection-1:1:link-1:2$/);
    assert.deepEqual(calls.kvWrites[0].options, { ttlInSeconds: 3539 });
    const cached = JSON.parse(calls.kvWrites[0].value);
    assert.equal(cached.accessToken, 'personal-token');
    assert.equal(calls.kvWrites[0].value.includes('workspace-id-token'), false);
  } finally { delete globalThis.currentUserClientTest; }
});

test('个人 token KV 读写不可用时不阻断当前个人身份调用', async () => {
  let writeAttempts = 0;
  const calls = fixture({
    kvGet: async () => { throw new Error('runtime_kv_unavailable'); },
    kvSet: async () => {
      writeAttempts += 1;
      throw new Error('runtime_kv_unavailable');
    },
  });
  try {
    const client = await getQiqiClientForCurrentUser();
    await client.request('/v2/list', { objectType: 'Customer' });
    assert.equal(calls.exchanges.length, 1);
    assert.equal(calls.requests[0].token, 'personal-token');
    assert.equal(writeAttempts, 1);
  } finally { delete globalThis.currentUserClientTest; }
});

test('企企未返回个人 token 过期时间时不持久化', async () => {
  const calls = fixture({
    exchange: async input => {
      calls.exchanges.push(input);
      return { accessToken: 'personal-token', expiresIn: null };
    },
  });
  try {
    const client = await getQiqiClientForCurrentUser();
    await client.request('/v2/list', { objectType: 'Customer' });
    assert.equal(calls.exchanges.length, 1);
    assert.equal(calls.requests[0].token, 'personal-token');
    assert.equal(calls.kvWrites.length, 0);
  } finally { delete globalThis.currentUserClientTest; }
});

test('缓存 token 返回 401 时删除旧值并重新换取一次', async () => {
  let exchangeCount = 0;
  let rejectFirstToken = false;
  const calls = fixture({
    exchange: async input => {
      calls.exchanges.push(input);
      exchangeCount += 1;
      return { accessToken: `personal-token-${exchangeCount}`, expiresIn: 3599 };
    },
    identity: async token => {
      if (token === 'personal-token-1' && rejectFirstToken) {
        throw Object.assign(new Error('qiqi_identity_failed'), { status: 401 });
      }
      return token.startsWith('personal-token-')
        ? { externalTenantId: 'tenant-1', externalTenantName: '企企租户', externalUserId: 'user-1' }
        : { externalTenantId: 'tenant-1', externalTenantName: '企企租户', externalUserId: 'admin-user' };
    },
  });
  try {
    await getQiqiClientForCurrentUser();
    rejectFirstToken = true;
    await getQiqiClientForCurrentUser();
    assert.equal(calls.exchanges.length, 2);
    assert.equal(calls.kvDeletes.length, 1);
    assert.equal(JSON.parse(calls.kvWrites.at(-1).value).accessToken, 'personal-token-2');
  } finally { delete globalThis.currentUserClientTest; }
});

test('Connection generation 变化后不复用上一代个人 token', async () => {
  const calls = fixture();
  try {
    await getQiqiClientForCurrentUser();
    globalThis.currentUserClientTest.connection = {
      ...globalThis.currentUserClientTest.connection,
      generation: '2',
    };
    await getQiqiClientForCurrentUser();
    assert.equal(calls.exchanges.length, 2);
    assert.equal(calls.kvWrites.length, 2);
    assert.notEqual(calls.kvWrites[0].key, calls.kvWrites[1].key);
  } finally { delete globalThis.currentUserClientTest; }
});

test('企企免登录 code 只为当前成员的精确映射人员签发', async () => {
  fixture();
  const requests = [];
  globalThis.currentUserClientTest.exchangeCode = async input => {
    requests.push(input);
    return { code: 'one-time-code' };
  };
  try {
    assert.deepEqual(await getQiqiLoginCodeForCurrentUser(), {
      code: 'one-time-code', clusterId: 'release-db-aws-1',
    });
    assert.deepEqual(requests, [{ workspaceIdToken: 'workspace-id-token', externalUserId: 'user-1' }]);
  } finally { delete globalThis.currentUserClientTest; }
});

test('Workspace OAuth 本身属于当前映射企企人员时可直接复用，不冒充其他人员', async () => {
  const calls = fixture({ identity: async token => ({ externalTenantId: 'tenant-1', externalTenantName: '企企租户',
    externalUserId: token === 'workspace-token' ? 'user-1' : 'unexpected-user' }) });
  try {
    const client = await getQiqiClientForCurrentUser();
    await client.request('/v2/list', { objectType: 'Customer' });
    assert.equal(calls.exchanges.length, 0);
    assert.equal(calls.requests[0].token, 'workspace-token');
  } finally { delete globalThis.currentUserClientTest; }
});

test('缺映射、非登录或停用人员均不调用代授权且不回退 Workspace token', async () => {
  for (const overrides of [
    { mapping: async () => { throw new Error('personnel_mapping_not_configured'); } },
    { person: async () => null },
    { person: async () => ({ id: 'user-1', isLoginUser: true, disabledTime: '2026-01-01' }) },
  ]) {
    const calls = fixture(overrides);
    try {
      await assert.rejects(getQiqiClientForCurrentUser());
      assert.equal(calls.exchanges.length, 0);
      assert.equal(calls.requests.length, 0);
    } finally { delete globalThis.currentUserClientTest; }
  }
});

test('代授权失败或 userinfo 不匹配时明确失败，不发送业务请求', async () => {
  for (const overrides of [
    { exchange: async () => { throw new Error('delegation_rejected'); } },
    { identity: async () => ({ externalTenantId: 'tenant-1', externalTenantName: '企企租户', externalUserId: 'other-user' }) },
  ]) {
    const calls = fixture(overrides);
    try {
      await assert.rejects(getQiqiClientForCurrentUser());
      assert.equal(calls.requests.length, 0);
    } finally { delete globalThis.currentUserClientTest; }
  }
});
