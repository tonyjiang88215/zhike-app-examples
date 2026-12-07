import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';

async function loadBundledModule(entryPoint) {
  const built = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
  );
}

const { createCurrentUserErp, getCurrentUserErpSession } = await loadBundledModule('src/server/erp-api.ts');
const { openQiqiRecord } = await (async () => {
  const built = await build({
    entryPoints: ['src/app/qiqi-record-link-ui.tsx'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [
      {
        name: 'mock-client-sdk',
        setup(pluginBuild) {
          pluginBuild.onResolve({ filter: /^(?:@77-zhike\/app-sdk\/(client|ui)|react(\/jsx-runtime)?)$/ }, args => ({
            path: args.path,
            namespace: 'mock-client',
          }));
          pluginBuild.onLoad({ filter: /.*/, namespace: 'mock-client' }, args => ({
            contents:
              args.path === '@77-zhike/app-sdk/client'
                ? 'export const openQiqiErpRecord = input => globalThis.erxRuntimeTest.openQiqiErpRecord(input);'
                : args.path === '@77-zhike/app-sdk/ui'
                  ? 'export const Button = () => null; export const Stack = () => null; export const TextBlock = () => null;'
                  : 'export const jsx = () => null; export const jsxs = () => null; export const Fragment = () => null; export default { useState: v => [v, () => {}] };',
            loader: 'js',
          }));
        },
      },
    ],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
  );
})();

test('getCurrentUserErpSession 直接复用平台 SDK 内置会话（并发调用合并换票、跨次不常驻令牌、零 KV 落盘）', async () => {
  const originalFetch = globalThis.fetch;
  let exchangeCount = 0;
  const kvWrites = [];
  globalThis.erxRuntimeTest = {
    set: (...args) => {
      kvWrites.push(args);
    },
  };
  globalThis.fetch = async url => {
    assert.ok(String(url).endsWith('/integrations/token-exchange'));
    exchangeCount += 1;
    await new Promise(r => setTimeout(r, 15));
    return Response.json({
      provider: 'qiqi_erp',
      accessToken: `token-${exchangeCount}`,
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: 'tenant-erx-1',
      externalUserId: 'user-erx-1',
      apiOrigin: 'https://openapi.example.77hub.com',
    });
  };

  try {
    const [s1, s2] = await Promise.all([getCurrentUserErpSession(), getCurrentUserErpSession()]);
    assert.equal(exchangeCount, 1);
    assert.equal(s1.externalTenantId, 'tenant-erx-1');
    assert.equal(s2.externalUserId, 'user-erx-1');
    assert.equal(s1.apiOrigin, 'https://openapi.example.77hub.com');

    const s3 = await getCurrentUserErpSession();
    assert.equal(exchangeCount, 2, '上一次调用结束后不得在模块内存常驻缓存个人令牌');
    assert.equal(s3.externalTenantId, 'tenant-erx-1');
    assert.equal(kvWrites.length, 0, '禁止将个人 accessToken 写入 KV');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});

test('缺少当前成员上下文时直接拒绝换票', async () => {
  globalThis.erxRuntimeTest = {
    user: { workspaceMemberId: '', displayName: '匿名', primaryEmailAddress: null, avatarUrl: null },
  };
  try {
    await assert.rejects(() => getCurrentUserErpSession(), /personal_execution_required/);
  } finally {
    delete globalThis.erxRuntimeTest;
  }
});

test('企企 /erx/api/v1 顶层对象权限与业务错误分类清晰', async () => {
  const originalFetch = globalThis.fetch;
  let mockResponse = Response.json(
    { success: false, error: { code: 'ACCESS_DENIED', subCode: 'OBJECT_PERMISSION_DENIED', message: '对象不允许访问' }, requestId: 'req-1' },
    { status: 403 },
  );
  globalThis.erxRuntimeTest = {
    getQiqiErpAccess: async () => ({
      provider: 'qiqi_erp',
      accessToken: 'personal-test-token',
      tokenType: 'Bearer',
      expiresAt: '2099-01-01T00:00:00Z',
      expiresIn: 600,
      externalTenantId: 'erp-tenant-1',
      externalUserId: 'erp-user-1',
      apiOrigin: 'https://ai-gateway.77hub.com',
    }),
  };
  globalThis.fetch = async () => mockResponse;
  const gqlBody = { query: '{ rows: Customer(criteriaStr: "id is not null", firstResult: 0, maxResult: 1) { id } }' };
  try {
    const erpClient = await createCurrentUserErp();
    await assert.rejects(
      () => erpClient.graphql(gqlBody),
      err => err.message === 'qiqi_object_access_denied' && err.erpDetails.message === '对象不允许访问',
    );

    mockResponse = Response.json(
      { success: false, error: { code: 'VALIDATION_ERROR', subCode: '0104', message: '业务校验失败' }, requestId: 'req-2' },
      { status: 422 },
    );
    await assert.rejects(
      () => erpClient.graphql(gqlBody),
      err => err.message === 'qiqi_validation_failed' && err.subCode === '0104',
    );

    mockResponse = Response.json({ data: { rows: [] } });
    await assert.rejects(
      () => erpClient.graphql(gqlBody),
      err => err.message === 'qiqi_envelope_invalid',
    );
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.erxRuntimeTest;
  }
});

test('openQiqiRecord 通过宿主 openQiqiErpRecord 支持全部 6 类 ERP 单据并拦截非法对象或单据 ID', async () => {
  const calls = [];
  globalThis.erxRuntimeTest = {
    openQiqiErpRecord: async input => {
      calls.push(input);
    },
  };

  try {
    const supported = ['Customer', 'ArContract', 'Project', 'Reimburse', 'Receipt', 'Timesheet'];
    for (const objectType of supported) {
      await openQiqiRecord({ objectType, objectId: 'rec_1001-A', label: objectType });
    }
    assert.equal(calls.length, 6);
    assert.deepEqual(calls[0], { objectType: 'Customer', objectId: 'rec_1001-A' });

    await assert.rejects(
      () => openQiqiRecord({ objectType: 'Account', objectId: 'rec_1', label: 'bad' }),
      /qiqi_record_object_unsupported/,
    );
    await assert.rejects(
      () => openQiqiRecord({ objectType: 'Project', objectId: "rec' OR 1=1", label: 'bad' }),
      /qiqi_record_identity_invalid/,
    );
  } finally {
    delete globalThis.erxRuntimeTest;
  }
});
