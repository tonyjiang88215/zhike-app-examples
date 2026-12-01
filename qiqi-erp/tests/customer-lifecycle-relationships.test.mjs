import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';
const compiled = await build({ entryPoints: ['src/server/functions/read-operating-relationships.server.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const { default: read } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
function fixture({ accountDenied = false, contactsDenied = false, incompleteRelation = false } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname; calls.push(path);
    if (path.endsWith('/accounts/records/a1')) return accountDenied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ objectSlug: 'accounts', recordId: 'a1', values: { owner_id: 'm1' } });
    if (path.endsWith('/members/m1')) return Response.json({ id: 'm1', displayName: '真实负责人', status: 'active' });
    if (path.endsWith('/contacts/records/query')) {
      assert.equal(init.method, 'POST');
      return contactsDenied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ items: [
        { objectSlug: 'contacts', recordId: 'c1', displayLabel: '真实联系人', values: { account_ids: incompleteRelation ? null : ['a1'], title: '财务经理', phone: '不返回的字段' } },
        { objectSlug: 'contacts', recordId: 'c2', displayLabel: '另一客户联系人', values: { account_ids: ['a2'], title: '经理' } },
      ], nextCursor: null });
    }
    throw new Error(path);
  };
  return calls;
}
test('真实关系读取只投影本客户，职位不当签署权，负责人不冒充 CS 或交付', async () => {
  fixture(); const result = await read({ recordId: 'a1' });
  assert.deepEqual(result.contacts, [{ id: 'c1', name: '真实联系人', title: '财务经理' }]);
  assert.deepEqual(result.owner, { id: 'm1', name: '真实负责人' });
  assert.equal(result.contactStatus, 'ready'); assert.equal(Object.hasOwn(result.contacts[0], 'phone'), false);
});
test('客户失权在读取其他来源前失败；单来源失败不伪造零覆盖', async () => {
  const calls = fixture({ accountDenied: true }); await assert.rejects(read({ recordId: 'a1' })); assert.equal(calls.length, 1);
  for (const options of [{ contactsDenied: true }, { incompleteRelation: true }]) {
    fixture(options); const result = await read({ recordId: 'a1' }); assert.notEqual(result.contactStatus, 'ready'); assert.equal(result.owner.name, '真实负责人');
  }
  await assert.rejects(read({ recordId: 'a1', userId: 'admin' }));
});
