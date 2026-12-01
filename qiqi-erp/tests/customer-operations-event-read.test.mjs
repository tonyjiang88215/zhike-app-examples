import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const compiled = await build({ entryPoints: ['src/server/functions/read-operating-event.server.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const read = (await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))).default;
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
function fixture({ denied = false, wrongAccount = false } = {}) {
 const calls = [];
 globalThis.fetch = async url => {
  const path = new URL(url).pathname; calls.push(path);
  if (path.endsWith('/accounts/records/a1')) return denied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户一', values: {} });
  assert.ok(path.endsWith('/notes/n1'));
  return Response.json({ id: { noteId: 'n1' }, title: '经营笔记', content: '完整原文', createdAt: '2026-10-11', relatedRecords: [{ objectSlug: 'accounts', recordId: wrongAccount ? 'a2' : 'a1' }] });
 };
 return calls;
}
test('展开原文先核验客户，再核验笔记身份与关联；不查询其他正文', async () => {
 const calls = fixture(); const result = await read({ accountId: 'a1', kind: 'note', recordId: 'n1' });
 assert.equal(result.body, '完整原文'); assert.equal(calls.length, 2);
 fixture({ wrongAccount: true }); await assert.rejects(read({ accountId: 'a1', kind: 'note', recordId: 'n1' }), /customer_mismatch/);
});
test('客户失权不发起正文查询，非法输入不触发任何业务读取', async () => {
 const calls = fixture({ denied: true }); await assert.rejects(read({ accountId: 'a1', kind: 'note', recordId: 'n1' })); assert.equal(calls.length, 1);
 const invalid = fixture(); await assert.rejects(read({ kind: 'note' })); assert.equal(invalid.length, 0);
});
