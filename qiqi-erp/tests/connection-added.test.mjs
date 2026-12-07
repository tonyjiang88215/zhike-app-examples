import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';

import { gqlListResult, v1Ok } from './helpers/graphql-mock.mjs';

const built = await build({
  entryPoints: ['src/app/events/connection-added.event.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs') },
});
const { default: connectionAdded } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const user = { id: 'ERP-U1', code: '001', name: '测试人员', statusId: 'UserStatus.incumbent',
  isBizUser: true, disabledTime: null, department: null };
const department = { id: 'ERP-D1', code: 'D001', name: '测试部门', disabledTime: null, parent: null };
const page = item => v1Ok(gqlListResult([item], 1));

test('OAuth 成功后只验证只读目录，不创建 Webhook Handler 或写入 KV', async () => {
  const calls = [];
  globalThis.qiqiRuntimeTest = {
    listWebhookHandlers: async () => { throw new Error('read_only_demo_must_not_list_handlers'); },
    createWebhookHandler: async () => { throw new Error('read_only_demo_must_not_create_handler'); },
    set: async () => { throw new Error('read_only_demo_must_not_write_kv'); },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/idps/userinfo')) {
      return Response.json({ tenant_id: 'ERP-T1', tenant_name: '测试 ERP 租户' });
    }
    const body = String(url).includes('/erx/api/v1/graphql');
    assert.equal(body, true);
    return calls.length === 0
      ? (calls.push('erp-list'), page(user))
      : page(department);
  };
  try {
    await connectionAdded({ connection: { value: 'fixture-token' } });
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.qiqiRuntimeTest;
  }
  assert.deepEqual(calls, ['erp-list']);
});
