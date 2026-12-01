import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const bundle = await build({
  entryPoints: ['src/server/zhike-open-api.ts'], bundle: true, write: false,
  format: 'esm', platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const { getRecord } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('App 数据读取使用 Runtime 的固定 OpenAPI 路由，避免走产品公网 HTTPS', async () => {
  const seen = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    seen.push(url.toString());
    if (url.origin !== 'https://api-clm.77hub.com' || url.pathname !== '/v1/objects/accounts/records/account-1') {
      return Response.json({ code: 'runtime_egress_origin_denied' }, { status: 403 });
    }
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-current-user-token');
    return Response.json({ recordId: 'account-1', displayLabel: '客户名称', values: {} });
  };
  try {
    const record = await getRecord('accounts', 'account-1');
    assert.equal(record.displayLabel, '客户名称');
    assert.equal(seen.length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
