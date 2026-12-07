import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const built = await build({
  entryPoints: ['src/server/erp-api.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const { getWorkspaceErp } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

async function rejectionFor(body, status = 400) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(body, { status });
  try {
    await getWorkspaceErp().graphql({ query: 'query { rows: WebHookDef(firstResult: 0, maxResult: 2) { id } }' });
    assert.fail('expected ERP request to fail');
  } catch (error) {
    return error;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('对象权限错误归类为 OAuth Client 对象未授权', async () => {
  const error = await rejectionFor({
    success: false,
    requestId: 'req-1',
    error: { code: 'ACCESS_DENIED', subCode: 'OBJECT_PERMISSION_DENIED', message: '对象不允许访问' },
  }, 403);
  assert.equal(error.message, 'qiqi_object_access_denied');
  assert.equal(error.erpCode, 'ACCESS_DENIED');
  assert.equal(error.erpDetails.message, '对象不允许访问');
});

test('其他业务错误归类为业务校验失败而不是信封异常', async () => {
  const error = await rejectionFor({
    success: false,
    requestId: 'req-2',
    error: { code: 'VALIDATION_ERROR', subCode: '0104', message: '业务校验失败' },
  }, 422);
  assert.equal(error.message, 'qiqi_validation_failed');
  assert.equal(error.erpCode, 'VALIDATION_ERROR');
});

test('缺少 data 且非错误信封才属于信封格式异常', async () => {
  const error = await rejectionFor({ unexpected: true }, 200);
  assert.equal(error.message, 'qiqi_envelope_invalid');
  assert.equal(error.erpCode, 'unknown');
});
