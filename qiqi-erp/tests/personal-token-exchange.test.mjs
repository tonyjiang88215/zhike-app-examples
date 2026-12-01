import assert from 'node:assert/strict';
import test from 'node:test';

import { exchangeQiqiPersonalToken, exchangeQiqiUserCode } from '../src/server/erp/personal-token-exchange.ts';

test('个人 token 交换只发送管理员 ID token 和目标 userId', async () => {
  const requests = [];
  const result = await exchangeQiqiPersonalToken({ workspaceIdToken: 'admin-id-token', externalUserId: 'user-1' }, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return new Response(JSON.stringify({ access_token: 'personal-access', expires_in: 3599,
        refresh_token: 'must-not-return', refresh_token_expires_in: 7200, id_token: 'must-not-return' }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.deepEqual(result, { accessToken: 'personal-access', expiresIn: 3599 });
  assert.equal(requests[0].url, 'https://idps.example.com/idps/admin/user-token');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.redirect, 'manual');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer admin-id-token');
  assert.deepEqual(JSON.parse(requests[0].init.body), { userId: 'user-1' });
  assert.equal(requests[0].init.body.includes('tenant'), false);
});

test('个人 token 交换按 HTTP 状态返回稳定错误且不保留响应正文', async () => {
  for (const [status, code] of [
    [400, 'qiqi_personal_token_request_invalid'],
    [401, 'qiqi_workspace_admin_session_invalid'],
    [403, 'qiqi_personal_token_exchange_forbidden'],
    [404, 'qiqi_personal_identity_not_found'],
    [500, 'qiqi_personal_token_exchange_unavailable'],
  ]) {
    await assert.rejects(
      exchangeQiqiPersonalToken({ workspaceIdToken: 'admin-id-token', externalUserId: 'user-1' }, {
        issuer: 'https://idps.example.com/idps',
        fetchImpl: async () => new Response('provider secret response', { status }),
      }),
      error => error.message === code && error.status === status
        && !JSON.stringify(error).includes('provider secret response'),
    );
  }
});

test('个人 token 交换拒绝缺少 access_token、超大响应和非 HTTPS issuer', async () => {
  const input = { workspaceIdToken: 'admin-id-token', externalUserId: 'user-1' };
  await assert.rejects(exchangeQiqiPersonalToken(input, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async () => new Response(JSON.stringify({ id_token: 'wrong' })),
  }), /qiqi_personal_token_response_invalid/);
  await assert.rejects(exchangeQiqiPersonalToken(input, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async () => new Response('x'.repeat(128 * 1024 + 1)),
  }), /qiqi_personal_token_response_invalid/);
  await assert.rejects(exchangeQiqiPersonalToken(input, {
    issuer: 'http://idps.example.com/idps', fetchImpl: async () => new Response('{}'),
  }), /qiqi_personal_token_endpoint_invalid/);
  await assert.rejects(exchangeQiqiPersonalToken(input, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async () => new Response(JSON.stringify({ access_token: 'personal-access', expires_in: '3599' })),
  }), /qiqi_personal_token_response_invalid/);
  assert.deepEqual(await exchangeQiqiPersonalToken(input, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async () => new Response(JSON.stringify({ access_token: 'personal-access' })),
  }), { accessToken: 'personal-access', expiresIn: null });
});

test('免登录 code 每次通过管理员 ID token 和目标 userId 单独换取', async () => {
  const requests = [];
  const result = await exchangeQiqiUserCode({ workspaceIdToken: 'admin-id-token', externalUserId: 'user-1' }, {
    issuer: 'https://idps.example.com/idps',
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return new Response(JSON.stringify({ code: 'one-time-code' }));
    },
  });
  assert.deepEqual(result, { code: 'one-time-code' });
  assert.equal(requests[0].url, 'https://idps.example.com/idps/admin/user-code');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer admin-id-token');
  assert.deepEqual(JSON.parse(requests[0].init.body), { userId: 'user-1' });
});

test('免登录 code 交换拒绝无效响应并按 HTTP 状态稳定报错', async () => {
  const input = { workspaceIdToken: 'admin-id-token', externalUserId: 'user-1' };
  await assert.rejects(exchangeQiqiUserCode(input, {
    issuer: 'https://idps.example.com/idps', fetchImpl: async () => new Response('{}'),
  }), /qiqi_user_code_response_invalid/);
  await assert.rejects(exchangeQiqiUserCode(input, {
    issuer: 'https://idps.example.com/idps', fetchImpl: async () => new Response('denied', { status: 403 }),
  }), error => error.message === 'qiqi_user_code_exchange_forbidden' && error.status === 403);
});
