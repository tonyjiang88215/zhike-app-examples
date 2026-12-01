import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { snapshotFixture } from './helpers/snapshot-fixture.mjs';
import { buildSnapshotRows, verifySnapshotRows } from '../src/server/customer-operations/snapshot-model.ts';
const functions = {};
for (const name of ['read-operating-map', 'read-operating-projects', 'read-operating-financial-detail']) {
  const compiled = await build({ entryPoints: [`src/server/functions/${name}.server.ts`], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  functions[name] = (await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`)).default;
}
const originalFetch = globalThis.fetch;
const sourceBundle = await build({ entryPoints: ['src/server/customer-operations/snapshot-source.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const { snapshotSourceAdapter } = await import(`data:text/javascript;base64,${Buffer.from(sourceBundle.outputFiles[0].text).toString('base64')}`);
afterEach(() => { globalThis.fetch = originalFetch; delete globalThis.operatingTest; });
async function fixture({ generatedFields = false, unresolvedProject = false } = {}) {
  const f = snapshotFixture(), base = f.ports.dataset;
  f.ports.dataset = async id => {
    const data = await base(id), prototype = data.contracts[0]; data.contracts = [];
    for (let c = 0; c < 30; c++) {
      const id = `contract-${data.recordId}-${c}`; data.contracts.push({ ...prototype, id });
      for (let p = 0; p < 10; p++) data.projects[0].contractSettlementItems.push({ id: `plan-${data.recordId}-${c}-${p}`, contractId: id, projectId: data.projects[0].id, settlementDate: '2026-10-18', originAmount: 10, originReceiptAmount: 0 });
    }
    if (unresolvedProject) data.contracts.push({ ...prototype, id: `unresolved-${data.recordId}`, projectId: data.recordId === 'a1' ? 'project-a2' : 'project-a1', originAmount: 150, arContractSettlementItems: [{ id: `unresolved-plan-${data.recordId}`, settlementDate: '2026-10-18', originAmount: 150, originReceiptAmount: 20 }] });
    return data;
  };
  await f.store.configure('source1', 0); const run = await f.store.begin(); for (let i = 0; i < 4; i++) await f.store.step(run.refresh.id);
  f.calls.length = 0;
  globalThis.operatingTest = { getSetting: async key => ({ value: key === 'customer-operations-snapshot-v1' ? f.state() : null, revision: f.revision() }) };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname; f.calls.push(['http', path, init.body ? JSON.parse(init.body) : null]);
    const schema = await f.ports.schema('source1');
    const actual = key => generatedFields ? 'generated_' + key : key;
    if (path.endsWith('/external-data/sources/source1')) return Response.json({ ...schema, fields: schema.fields.map(field => ({ ...field, label: field.fieldKey, fieldKey: actual(field.fieldKey) })) });
    if (path.endsWith('/external-data/sources/source1/batches')) {
      const request = JSON.parse(init.body), logical = key => generatedFields ? key.replace(/^generated_/, '') : key;
      return Response.json(await f.ports.publish('source1', { ...request, rows: request.rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [logical(key), value]))) }));
    }
    if (path.endsWith('/external-data/sources/source1/records/query')) {
      const request = JSON.parse(init.body), logical = key => generatedFields ? key.replace(/^generated_/, '') : key;
      const page = await f.ports.query('source1', { ...request, fields: request.fields.map(logical), filters: request.filters.map(filter => ({ ...filter, field: logical(filter.field) })) });
      return Response.json({ ...page, fields: page.fields.map(field => ({ ...field, fieldSlug: actual(field.fieldSlug) })), items: page.items.map(row => ({ ...row, values: Object.fromEntries(Object.entries(row.values).map(([key, value]) => [actual(key), value])) })) });
    }
    if (path.endsWith('/objects/accounts/records')) return Response.json({ items: ['a1', 'a2'].map(recordId => ({ objectSlug: 'accounts', recordId, displayLabel: `客户${recordId}`, values: {} })), nextCursor: null });
    if (path.match(/\/objects\/accounts\/records\/a[12]$/)) {
      const id = path.split('/').at(-1);
      return f.control.failAccount === id ? Response.json({ code: 'record_not_found' }, { status: 404 }) : Response.json({ objectSlug: 'accounts', recordId: id, displayLabel: `客户${id}`, values: {} });
    }
    throw new Error('unexpected_network_request');
  };
  return f;
}
const filters = call => Object.fromEntries(call[1].filters.map(filter => [filter.field, filter.value]));
test('首页只查询活动客户 header；切客只取项目，两者均零 ERP、零合同计划读取', async () => {
  const f = await fixture();
  const map = await functions['read-operating-map'](); assert.equal(map.erpFailed, false); assert.equal(map.erp.items.length, 2); assert.equal(map.erp.items[0].contractGross, 3000); assert.equal(map.erp.items[0].amountBasis, 'contract-outstanding');
  let queries = f.calls.filter(call => call[0] === 'query'); assert.equal(queries.length, 1); assert.equal(filters(queries[0]).kind, 'customer');
  f.calls.length = 0;
  const projects = await functions['read-operating-projects']({ recordId: 'a1' }); assert.equal(projects.items.length, 1); assert.equal(projects.items[0].contractAmount, 3000); assert.equal(Object.hasOwn(projects.items[0], 'contracts'), false);
  queries = f.calls.filter(call => call[0] === 'query'); assert.deepEqual(queries.map(call => filters(call).kind), ['customer', 'project']); assert.equal(queries.every(call => filters(call).account_id === 'a1'), true);
  assert.equal(f.calls.some(call => call[0] === 'erp'), false);
});
test('展开和翻页在数据库按本项目+行类型取10条；收款计划按本合同过滤', async () => {
  const f = await fixture(), active = f.state().active;
  const input = { recordId: 'a1', projectId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey, batchId: active.id, kind: 'contract' };
  const first = await functions['read-operating-financial-detail'](input); assert.equal(first.items.length, 10); assert.equal(first.total, 30); assert.ok(first.nextCursor);
  let calls = f.calls.filter(call => call[0] === 'query'); assert.equal(calls.length, 3); assert.deepEqual(calls.map(call => filters(call).kind), ['customer', 'project', 'contract']); assert.equal(calls.at(-1)[1].limit, 10); assert.equal(filters(calls.at(-1)).project_id, 'project-a1');
  f.calls.length = 0; const second = await functions['read-operating-financial-detail']({ ...input, cursor: first.nextCursor }); assert.equal(second.items.length, 10); assert.equal(new Set([...first.items, ...second.items].map(row => row.entity_id)).size, 20); assert.equal(f.calls.filter(call => call[0] === 'query').at(-1)[1].cursor, first.nextCursor);
  f.calls.length = 0; const plans = await functions['read-operating-financial-detail']({ ...input, kind: 'settlement', contractId: String(first.items[0].entity_id) }); assert.equal(plans.items.length, 10); assert.equal(plans.total, 10);
  calls = f.calls.filter(call => call[0] === 'query'); assert.equal(filters(calls.at(-1)).parent_id, first.items[0].entity_id); assert.equal(filters(calls.at(-1)).kind, 'settlement');
});
test('客户失权在明细查询前失败；旧批次、假项目、跨客合同、额外成员参数不能读取', async () => {
  const f = await fixture(), active = f.state().active;
  f.control.failAccount = 'a1'; await assert.rejects(functions['read-operating-projects']({ recordId: 'a1' })); assert.equal(f.calls.some(call => call[0] === 'query'), false);
  f.control.failAccount = null;
  const input = { recordId: 'a1', projectId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey, batchId: active.id, kind: 'contract' };
  for (const extra of [{ batchId: 'old-batch' }, { projectId: 'project-a2' }, { kind: 'settlement', contractId: 'contract-a2-0' }, { userId: 'manager' }]) await assert.rejects(functions['read-operating-financial-detail']({ ...input, ...extra }));
});
test('未核验项目合同只进入客户总额；跨客项目引用和未绑定合同不能经合作展开读取', async () => {
  const f = await fixture({ unresolvedProject: true }), active = f.state().active;
  const map = await functions['read-operating-map'](); assert.equal(map.erp.items[0].contractGross, 3150);
  const projects = await functions['read-operating-projects']({ recordId: 'a1' }); assert.equal(projects.items[0].contractAmount, 3000);
  f.calls.length = 0;
  const input = { recordId: 'a1', projectId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey, batchId: active.id, kind: 'contract' };
  const contracts = await functions['read-operating-financial-detail'](input); assert.equal(contracts.total, 30);
  assert.ok(contracts.items.every(row => row.parent_id === 'project-a1'));
  assert.equal(filters(f.calls.filter(call => call[0] === 'query').at(-1)).parent_id, 'project-a1');
  await assert.rejects(functions['read-operating-financial-detail']({ ...input, projectId: 'project-a2' }));
  await assert.rejects(functions['read-operating-financial-detail']({ ...input, kind: 'settlement', contractId: 'unresolved-a1' }));
});
test('原生来源生成字段 slug：正式查询使用实际标识，回读金额与合同身份仍核验', async () => {
  const f = await fixture({ generatedFields: true }), map = await functions['read-operating-map']();
  assert.equal(map.erpFailed, false); assert.equal(map.erp.items[0].contractGross, 3000);
  const http = f.calls.find(call => call[0] === 'http' && call[1].endsWith('/records/query'));
  assert.equal(http[2].filters.find(filter => filter.value === 'customer').field, 'generated_kind');
  assert.ok(http[2].fields.every(key => key.startsWith('generated_')));
  f.calls.length = 0;
  const active = f.state().active, page = await functions['read-operating-financial-detail']({ recordId: 'a1', projectId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey, batchId: active.id, kind: 'contract' });
  assert.equal(page.items.length, 10); assert.equal(page.items[0].amount, 100);
  assert.equal(f.calls.filter(call => call[0] === 'http' && call[1].endsWith('/external-data/sources/source1')).length, 1);
});
test('原生生成字段的提交与独立回读闭环，业务键、完整 hash 和数字均保真', async () => {
  const f = await fixture({ generatedFields: true }), source = snapshotSourceAdapter();
  const input = { batchId: 'generated-batch', captureId: 'capture-1', originKey: 'org1', capturedAt: '2026-10-13T00:00:00.000Z' };
  const rows = await buildSnapshotRows({ ...f.dataset('a1'), customerCode: 'KH001' }, input);
  const schema = await source.schema('source1');
  const published = await source.publish('source1', { idempotencyKey: 'generated-import', expectedSchemaRevision: schema.schemaRevision, rows });
  assert.equal(published.status, 'published');
  const wire = f.calls.find(call => call[0] === 'http' && call[1].endsWith('/batches'))[2];
  assert.ok(wire.rows.every(row => Object.keys(row).every(key => key.startsWith('generated_'))));
  const page = await source.query('source1', { fields: schema.fields.map(field => field.fieldKey), filters: [{ field: 'batch_id', operator: 'eq', value: input.batchId }], limit: 100 });
  const verified = await verifySnapshotRows(page.items.map(row => row.values), { ...input, accountId: 'a1' });
  assert.equal(verified.length, rows.length); assert.equal(verified.find(row => row.kind === 'customer').code, 'KH001');
});
