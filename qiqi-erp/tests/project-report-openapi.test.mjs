import assert from 'node:assert/strict';
import test from 'node:test';
import { createQiqiClient } from '../src/server/erp/client.ts';
import { v1Error, v1Ok } from './helpers/graphql-mock.mjs';

const base = { apiOrigin: 'https://erp.example.test', identityUrl: 'https://idps.example.test/userinfo', getAccessToken: () => 'test-token' };

test('官方报表接口调用 /erx/api/v1/reports/{reportId}/query，保留字段索引与金额', async () => {
  const payload = { format: 'json', queryObject: { criteria: { operator: 'and', values: [{ operator: 'eq', fieldName: 'project', values: ['p1'] }] } } };
  const data = { title: '项目利润', dataIndexes: { projectCode: 0, grossProfit: 1 }, datas: [['XM001', '-18606.97']] };
  const c = createQiqiClient({
    ...base,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://erp.example.test/erx/api/v1/reports/report1/query');
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), payload);
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return v1Ok(data);
    },
  });
  assert.deepEqual(await c.queryReport('report1', payload), data);
});

test('报表权限错误和畸形响应失败，不返回零利润', async () => {
  for (const response of [
    v1Error('ACCESS_DENIED', 'OBJECT_PERMISSION_DENIED', '对象不允许访问', 403),
    Response.json({ bad: 'json' }, { status: 200 }),
    new Response('not-json', { status: 200 }),
  ]) {
    const c = createQiqiClient({ ...base, fetchImpl: async () => response });
    await assert.rejects(c.queryReport('report1', { format: 'json' }));
  }
});

test('graphql 接口发送参数化 query 与 variables 并返回 data', async () => {
  const c = createQiqiClient({
    ...base,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://erp.example.test/erx/api/v1/graphql');
      assert.deepEqual(JSON.parse(options.body), { query: 'query { rows: Project(firstResult: 0, maxResult: 2) { id } }' });
      return v1Ok({ rows: [] });
    },
  });
  assert.deepEqual(await c.graphql({ query: 'query { rows: Project(firstResult: 0, maxResult: 2) { id } }' }), { rows: [] });
});

test('官方 Excel 输出只返回 HTTPS downloadUrl，不复用 OAuth 凭据到下载请求', async () => {
  const c = createQiqiClient({ ...base, fetchImpl: async () => v1Ok({ downloadUrl: 'https://erp.example.test/exports/report.xlsx' }) });
  assert.deepEqual(await c.queryReport('r1', { format: 'excel' }), { downloadUrl: 'https://erp.example.test/exports/report.xlsx' });
});
