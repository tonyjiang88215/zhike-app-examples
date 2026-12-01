import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const helpers = await build({ entryPoints: ['src/server/customer-operations/erp-source.ts'], bundle: true, write: false, format: 'esm',
  platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const { ERP_FIELD_TYPES, parseErpSource } = await import(`data:text/javascript;base64,${Buffer.from(helpers.outputFiles[0].text).toString('base64')}`);

const functions = {};
for (const name of ['read-operating-map', 'read-operating-erp', 'save-operating-erp-source']) {
  const result = await build({ entryPoints: [`src/server/functions/${name}.server.ts`], bundle: true, write: false, format: 'esm',
    platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  functions[name] = (await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)).default;
}
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; delete globalThis.operatingTest; });
const config = () => ({ version: 1, sourceId: 'source1', fields: Object.fromEntries(Object.keys(ERP_FIELD_TYPES).map(k => [k, `f_${k}`])),
  customerCodes: { a1: '02000001', a2: '02000002' } });
const record = (code, id = `r${code}`) => ({ recordId: id, displayLabel: '同名客户', revision: 2,
  values: Object.fromEntries(Object.entries(ERP_FIELD_TYPES).map(([k, type]) => [`f_${k}`, k === 'customerCode' ? code : type === 'number' ? '0' : type === 'date' ? '2026-10-09' : '范围原文'])) });
const page = (items = [record('02000002'), record('02000001')]) => ({ sourceId: 'source1', schemaHash: 'schema2', dataRevision: 2,
  fields: Object.entries(ERP_FIELD_TYPES).map(([k, valueType]) => ({ fieldSlug: `f_${k}`, valueType })), items, nextCursor: null });
function fixture(options = {}) {
  const calls = [], saved = [];
  globalThis.operatingTest = {
    getSetting: async key => key === 'customer-operations-snapshot-v1' ? { value: options.snapshotState ?? null, revision: 0 } : ({ value: options.config === undefined ? config() : options.config, revision: options.revision ?? 1 }),
    requireWorkspaceAdmin: async () => { if (options.denyAdmin) throw new Error('admin_required'); },
    setSetting: async (...args) => { saved.push(args); return { revision: 2 }; },
  };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(String(url)).pathname; calls.push({ path, init });
    if (path === '/v1/objects/accounts/records') return Response.json({ items: (options.accounts ?? ['a1', 'a2']).map(id => ({
      objectSlug: 'accounts', recordId: id, displayLabel: '同名客户', values: {},
    })), nextCursor: null });
    assert.equal(path, '/v1/external-data/sources/source1/records/query');
    assert.equal(init.method, 'POST');
    return options.respond ? options.respond(JSON.parse(init.body)) : Response.json(options.page ?? page());
  };
  return { calls, saved };
}
test('27客户以一页正式外部查询读取，稳定编码关联而非名称；缺失金额保留未知', async () => {
  const c = config(); c.customerCodes = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [`a${i}`, `C${i}`]));
  const p = page(Array.from({ length: 27 }, (_, i) => record(`C${26-i}`)));
  delete p.items[0].values.f_expenses;
  p.items[1].values.f_received = '434900.25';
  const f = fixture({ config: c, accounts: Object.keys(c.customerCodes), page: p });
  const result = await functions['read-operating-erp']();
  assert.equal(result.items.length, 27); assert.equal(f.calls.length, 2);
  assert.equal(result.items[0].accountId, 'a26'); assert.equal(result.items[0].expenses, null);
  assert.equal(result.items[1].received, 434900.25);
  assert.deepEqual(Object.keys(JSON.parse(f.calls[1].init.body)).sort(), ['fields', 'limit']);
});
test('配置不授予客户权限，来源拒绝不回退静态数据或其他凭据', async () => {
  fixture({ accounts: ['a1'] });
  assert.deepEqual((await functions['read-operating-erp']()).items.map(r => r.accountId), ['a1']);
  const f = fixture({ respond: () => Response.json({ code: 'not_found' }, { status: 404 }) });
  await assert.rejects(functions['read-operating-erp'](), /not_found/); assert.equal(f.calls.length, 2);
  fixture({ config: null });
  assert.deepEqual(await functions['read-operating-erp'](), { status: 'not-configured' });
});
test('重复客户编码、错误来源或字段、非法金额/日期/计数拒绝交付', async () => {
  for (const change of [p => { p.items.push(record('02000001', 'other')); }, p => { p.sourceId = 'foreign'; },
    p => { p.fields[0].valueType = 'number'; }, p => { p.items[0].revision = 3; },
    p => { p.items[0].values.f_received = 'Infinity'; }, p => { p.items[0].values.f_received = true; },
    p => { p.items[0].values.f_snapshotDate = '2026-02-30'; }, p => { p.items[0].values.f_projectCount = '1.2'; }]) {
    const p = page(); change(p); fixture({ page: p });
    await assert.rejects(functions['read-operating-erp'](), /operating_erp_/);
  }
});
test('分页读取不混合数据版本，重复游标不能伪装全量', async () => {
  for (const mode of ['version', 'cursor']) {
    fixture({ respond: body => Response.json({ ...page([record(body.cursor ? '02000002' : '02000001')]),
      dataRevision: mode === 'version' && body.cursor ? 3 : 2, nextCursor: 'same' }) });
    await assert.rejects(functions['read-operating-erp'](), /snapshot_changed|cursor_invalid/);
  }
  const f = fixture({ respond: body => Response.json({ ...page([record(body.cursor ? '02000002' : '02000001')]),
    nextCursor: body.cursor ? null : 'next' }) });
  assert.equal((await functions['read-operating-erp']()).items.length, 2); assert.equal(f.calls.length, 3);
});
test('来源配置只允许引用，保存需管理员、CAS及当前客户/外部数据双重回读', async () => {
  const c = config(); assert.equal(parseErpSource(c).sourceId, 'source1');
  for (const bad of [{ ...c, amounts: {} }, { ...c, customerCodes: { a1: 'same', a2: 'same' } },
    { ...c, fields: { ...c.fields, received: c.fields.expenses } }]) assert.throws(() => parseErpSource(bad), /config_invalid/);
  const f = fixture(); const result = await functions['save-operating-erp-source']({ config: c, expectedRevision: 1 });
  assert.equal(result.customerCount, 2); assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0][0], 'customer-operations-erp-source');
  assert.equal('items' in f.saved[0][1], false);
  for (const options of [{ denyAdmin: true }, { revision: 2 }, { accounts: ['a1'] }, { page: page([record('02000001')]) }]) {
    const denied = fixture(options);
    await assert.rejects(functions['save-operating-erp-source']({ config: c, expectedRevision: 1 }));
    assert.equal(denied.saved.length, 0);
  }
});

test('地图首屏复用获权目录，只查询客户及ERP，不读取任何正文或报价', async () => {
 const f = fixture(); const result = await functions['read-operating-map']();
 assert.equal(result.directory.items.length, 2); assert.equal(result.erp.status, 'ready');
 assert.equal(f.calls.length, 2); assert.equal(f.calls.filter(c => c.path.includes('/accounts/records')).length, 1);
 const denied = fixture({ respond: () => Response.json({ code: 'insufficient_scope' }, { status: 403 }) });
 const failed = await functions['read-operating-map']();
 assert.equal(failed.directory.items.length, 2); assert.equal(failed.erp, null); assert.equal(failed.erpFailed, true);
 assert.equal(denied.calls.length, 2);
});
test('首次绑定候选来源而尚未全量核验时，地图继续读取旧正式 ERP 数据', async () => {
 const f = fixture({ snapshotState: { version: 1, sourceId: 'new-source', active: null, previous: null, refresh: null } });
 const result = await functions['read-operating-map']();
 assert.equal(result.erpFailed, false); assert.equal(result.erp.sourceId, 'source1'); assert.equal(result.erp.items.length, 2);
 assert.equal(f.calls.some(call => call.path.includes('new-source')), false);
});
