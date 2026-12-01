import assert from 'node:assert/strict';
import test from 'node:test';
import { createQiqiClient } from '@77-zhike/qiqi-openapi';

const base = {
  apiOrigin: 'https://erp.example.test',
  identityUrl: 'https://idps.example.test/idps/userinfo',
};

test('显式身份快照复用同一 Token，换 Token 和失败仍重新验证', async () => {
  const seen = [];
  let token = 'one', failNext = false;
  const client = createQiqiClient({ ...base, reuseIdentity: true, getAccessToken: () => token,
    fetchImpl: async (_url, options) => {
      seen.push(options.headers.Authorization);
      if (failNext) { failNext = false; return new Response('', { status: 401 }); }
      return Response.json({ tenant_id: `tenant-${token}`, tenant_name: '企企租户', user_id: `user-${token}` });
    },
  });
  const [tenant, user] = await Promise.all([client.readTenantIdentity(), client.readUserIdentity()]);
  assert.equal(tenant.externalTenantId, user.externalTenantId);
  assert.deepEqual(seen, ['Bearer one']);
  token = 'two';
  assert.equal((await client.readUserIdentity()).externalUserId, 'user-two');
  token = 'three'; failNext = true;
  await assert.rejects(client.readTenantIdentity(), error => error.status === 401);
  assert.equal((await client.readUserIdentity()).externalUserId, 'user-three');
  assert.deepEqual(seen, ['Bearer one', 'Bearer two', 'Bearer three', 'Bearer three']);
});

test('默认客户端和新的执行客户端不复用上次身份', async () => {
  let reads = 0;
  const options = { ...base, getAccessToken: () => 'same-token',
    fetchImpl: async () => { reads += 1;
      return Response.json({ tenant_id: 'tenant', tenant_name: '租户', user_id: 'user' }); },
  };
  const ordinary = createQiqiClient(options);
  await ordinary.readTenantIdentity(); await ordinary.readUserIdentity();
  const firstExecution = createQiqiClient({ ...options, reuseIdentity: true });
  await firstExecution.readTenantIdentity(); await firstExecution.readUserIdentity();
  await createQiqiClient({ ...options, reuseIdentity: true }).readTenantIdentity();
  assert.equal(reads, 4);
});

test('每次请求重新取得 token，OAuth2 信封只展开一次', async () => {
  const seen = [];
  let tokenNumber = 0;
  const client = createQiqiClient({ ...base,
    getAccessToken: () => `token-${++tokenNumber}`,
    fetchImpl: async (url, options) => {
      seen.push({ url, authorization: options.headers.Authorization, body: JSON.parse(options.body), redirect: options.redirect });
      return Response.json({ json: JSON.stringify({ data: { list: [{ id: 'p1' }] } }) });
    },
  });
  assert.deepEqual((await client.request('/v2/list', { objectType: 'Project' })).data.list, [{ id: 'p1' }]);
  await client.request('/v2/list', { objectType: 'Project' });
  assert.equal(tokenNumber, 2);
  assert.deepEqual(seen.map(item => item.authorization), ['Bearer token-1', 'Bearer token-2']);
  assert.equal(seen[0].url, 'https://erp.example.test/v2/list');
  assert.deepEqual(seen[0].body, { json: '{"objectType":"Project"}' });
  assert.equal(seen[0].redirect, 'manual');
});

test('企企错误和 token 被安全归类、去敏', async () => {
  const client = createQiqiClient({ ...base, getAccessToken: () => 'sensitive-token',
    fetchImpl: async () => Response.json({ error: { code: '0104', message: 'Bearer sensitive-token failed' } }),
  });
  await assert.rejects(client.request('/v2/add', { objectType: 'Project' }), error => {
    assert.equal(error.message, 'qiqi_business_failed');
    assert.equal(error.erpCode, '0104');
    assert.doesNotMatch(JSON.stringify(error.erpDetails), /sensitive-token/);
    return true;
  });
});

test('只有显式的新增草稿请求携带 Save-As-Draft 头', async () => {
  const seen = [];
  const client = createQiqiClient({ ...base, getAccessToken: () => 'token',
    fetchImpl: async (_url, options) => {
      seen.push(options.headers);
      return Response.json({ json: JSON.stringify({ id: 'project-1' }) });
    },
  });
  await client.request('/v2/add', { objectType: 'Customer' });
  await client.request('/v2/add', { objectType: 'Project' }, { saveAsDraft: true });
  assert.equal(seen[0]['Save-As-Draft'], undefined);
  assert.equal(seen[1]['Save-As-Draft'], 'true');
  await assert.rejects(client.request('/v2/list', { objectType: 'Project' }, { saveAsDraft: true }),
    /qiqi_save_as_draft_invalid/);
});

test('读取租户身份不缓存 token，拒绝非 HTTPS 地址与非法身份响应', async () => {
  assert.throws(() => createQiqiClient({ ...base, apiOrigin: 'http://erp.example.test', getAccessToken: () => 'x' }),
    /qiqi_endpoint_invalid/);
  let tokenNumber = 0;
  const client = createQiqiClient({ ...base, getAccessToken: () => `token-${++tokenNumber}`,
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer token-1');
      return Response.json({ tenant_id: 't1', tenant_name: '企企测试租户', cluster_id: 'release-db-aws-1' });
    },
  });
  assert.deepEqual(await client.readTenantIdentity(), { externalTenantId: 't1', externalTenantName: '企企测试租户' });
  assert.equal(tokenNumber, 1);
});

test('租户 Web 路由身份显式返回 cluster_id，并拒绝把路径片段当作 cluster_id', async () => {
  const valid = createQiqiClient({ ...base, getAccessToken: () => 'token',
    fetchImpl: async () => Response.json({
      tenant_id: 't1', tenant_name: '企企测试租户', cluster_id: 'release-db-aws-1',
    }),
  });
  assert.deepEqual(await valid.readTenantRoutingIdentity(), {
    externalTenantId: 't1', externalTenantName: '企企测试租户', externalClusterId: 'release-db-aws-1',
  });

  const invalid = createQiqiClient({ ...base, getAccessToken: () => 'token',
    fetchImpl: async () => Response.json({
      tenant_id: 't1', tenant_name: '企企测试租户', cluster_id: '../other',
    }),
  });
  await assert.rejects(invalid.readTenantRoutingIdentity(), /qiqi_cluster_identity_invalid/);
});
