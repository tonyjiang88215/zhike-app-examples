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
const { erp } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

async function rejectionFor(body) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(body);
  try {
    await erp('/v2/list', { objectType: 'WebHookDef' });
    assert.fail('expected ERP request to fail');
  } catch (error) {
    return error;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('顶层对象权限错误归类为 OAuth Client 对象未授权', async () => {
  const error = await rejectionFor({ error: '对象不允许访问' });
  assert.equal(error.message, 'qiqi_object_access_denied');
  assert.equal(error.erpCode, 'unknown');
  assert.equal(error.erpDetails, '对象不允许访问');
});

test('其他顶层业务错误不是信封格式异常', async () => {
  const error = await rejectionFor({ error: { code: '0104', message: '业务校验失败' } });
  assert.equal(error.message, 'qiqi_business_failed');
  assert.equal(error.erpCode, '0104');
});

test('没有 json 也没有业务错误才属于信封格式异常', async () => {
  const error = await rejectionFor({ success: true });
  assert.equal(error.message, 'qiqi_envelope_invalid');
  assert.equal(error.erpCode, 'unknown');
});
