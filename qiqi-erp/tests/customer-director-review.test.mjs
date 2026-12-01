import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const result = await build({ entryPoints: ['src/server/customer-operations/director-review.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const { readDirectorReview } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; delete globalThis.operatingTest; });
function fixture({ wrongAccount = false, denied = false } = {}) {
 const calls = [];
 globalThis.operatingTest = { getSetting: async () => ({ value: { version: 1, customerGoal: null, successOwner: null, conditionsClues: 'cf_conditions', successClues: 'cf_success' } }) };
 globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname; calls.push({ path, method: init.method ?? 'GET' });
  if (path.endsWith('/accounts/records/a1')) return Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '实际客户', values: { id: 'a1' } });
  if (path.endsWith('/opportunities/records/o1')) return denied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ objectSlug: 'opportunities', recordId: 'o1', displayLabel: '实际合作', values: { id: 'o1', account_id: wrongAccount ? 'a2' : 'a1', stage: 'qualified', amount: 90000, requirement_summary: '实际客户要求', cf_conditions: '采购候选，待核实', cf_success: '成功候选，待讨论' } });
  if (path.endsWith('/objects/opportunities')) return Response.json({ object: { objectSlug: 'opportunities' }, fields: [{ fieldSlug: 'stage', options: [{ value: 'qualified', label: '需求确认' }] }] });
  if (path.endsWith('/notes/records/query')) return Response.json({ items: [], nextCursor: null });
  throw new Error('unexpected ' + path);
 };
 return calls;
}
test('CO-DIR-003 本项复盘直接GET精确商机，不扫描全部商机/普通笔记/任务/联系人/报价/ERP', async () => {
 const calls = fixture(), value = await readDirectorReview({ recordId: 'a1', cooperation: { kind: 'opportunity', recordId: 'o1' } });
 assert.equal(value.status, 'ready'); assert.equal(value.customer.id, 'a1'); assert.equal(value.customer.opportunities[0].id, 'o1');
 assert.equal(value.customer.opportunities[0].businessContext.requirement, '实际客户要求');
 assert.equal(value.customer.opportunities[0].aiClues.conditions, '采购候选，待核实');
 assert.ok(calls.some(c => c.path.endsWith('/opportunities/records/o1')));
 assert.equal(calls.some(c => /opportunities\/records\/query|tasks|contacts|activities|business-truth|external-data|quotes_/.test(c.path)), false);
 assert.equal(calls.some(c => c.method !== 'GET' && !c.path.endsWith('/notes/records/query')), false);
});

test('ERP核心并行读取header和精确项目，header失败仍拒绝整个复盘', async () => {
 const { snapshotFixture } = await import('./helpers/snapshot-fixture.mjs');
 const f = snapshotFixture(); await f.store.configure('source1', 0); const run = await f.store.begin();
 for (let i = 0; i < 4; i++) await f.store.step(run.refresh.id);
 let releaseHeader, projectStarted = false;
 const gate = new Promise(resolve => { releaseHeader = resolve; });
 globalThis.operatingTest = { getSetting: async key => ({ value: key === 'customer-operations-snapshot-v1' ? f.state() : null }) };
 globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname;
  if (path.endsWith('/accounts/records/a1')) return Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户甲', values: {} });
  if (path.endsWith('/notes/records/query')) return Response.json({ items: [], nextCursor: null });
  if (path.endsWith('/external-data/sources/source1')) { const schema = await f.ports.schema('source1'); return Response.json({ ...schema, fields: schema.fields.map(field => ({ ...field, label: field.fieldKey })) }); }
  if (path.endsWith('/external-data/sources/source1/records/query')) {
   const query = JSON.parse(init.body), kind = query.filters.find(filter => filter.field === 'kind').value;
   if (kind === 'project') projectStarted = true;
   if (kind === 'customer') await gate;
   const page = await f.ports.query('source1', query);
   if (kind === 'customer') page.items = [];
   return Response.json(page);
  }
  throw new Error('unexpected ' + path);
 };
 const active = f.state().active;
 const pending = readDirectorReview({ recordId: 'a1', cooperation: { kind: 'project', recordId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey } });
 const rejected = assert.rejects(pending, /operating_snapshot_capture_changed/);
 await new Promise(resolve => setImmediate(resolve));
 try { assert.equal(projectStarted, true, '不能等header返回后才读取精确项目'); }
 finally { releaseHeader(); await rejected; }
});
test('CO-DIR-002 其他客户商机/失权拒绝，不能回退到客户的新商机', async () => {
 for (const options of [{ wrongAccount: true }, { denied: true }]) {
  const calls = fixture(options); await assert.rejects(readDirectorReview({ recordId: 'a1', cooperation: { kind: 'opportunity', recordId: 'o1' } }));
  assert.equal(calls.some(c => c.path.endsWith('/opportunities/records/query')), false);
 }
});
test('客户层先读目标与完整管理历史，不伪称没有合作，不预读背景目录', async () => {
 const calls = fixture(), value = await readDirectorReview({ recordId: 'a1', cooperation: null });
 assert.equal(value.customer.id, 'a1'); assert.equal(value.projectsRead, false);
 assert.equal(calls.some(c => /opportunities|contacts|tasks|activities|external-data/.test(c.path)), false);
});

test('CO-DIR-002/003 ERP复盘只取精确项目，保留客户/来源/活动批次/原始身份核验', async () => {
 const { snapshotFixture } = await import('./helpers/snapshot-fixture.mjs');
 const f = snapshotFixture(); await f.store.configure('source1', 0); const run = await f.store.begin();
 for (let i = 0; i < 4; i++) await f.store.step(run.refresh.id);
 f.calls.length = 0;
 globalThis.operatingTest = { getSetting: async key => ({ value: key === 'customer-operations-snapshot-v1' ? f.state() : null }) };
 globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname;
  if (path.endsWith('/accounts/records/a1')) return Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户甲', values: {} });
  if (path.endsWith('/notes/records/query')) return Response.json({ items: [], nextCursor: null });
  if (path.endsWith('/external-data/sources/source1')) { const schema = await f.ports.schema('source1'); return Response.json({ ...schema, fields: schema.fields.map(field => ({ ...field, label: field.fieldKey })) }); }
  if (path.endsWith('/external-data/sources/source1/records/query')) return Response.json(await f.ports.query('source1', JSON.parse(init.body)));
  throw new Error('unexpected ' + path);
 };
 const active = f.state().active, scope = { recordId: 'a1', cooperation: { kind: 'project', recordId: 'project-a1', sourceId: active.sourceId, originKey: active.originKey } };
 const value = await readDirectorReview(scope);
 assert.equal(value.projects.items.length, 1); assert.equal(value.projects.items[0].recordId, 'project-a1'); assert.equal(value.projectsRead, true);
 const queries = f.calls.filter(c => c[0] === 'query').map(c => Object.fromEntries(c[1].filters.map(filter => [filter.field, filter.value])));
 assert.deepEqual(queries.map(q => q.kind), ['customer','project']); assert.equal(queries[1].entity_id, 'project-a1');
 assert.equal(value.projects.items[0].originKey, active.originKey);
 assert.ok(queries.every(q => q.account_id === 'a1' && q.batch_id === active.id && q.capture_id === active.captures.a1.id));
 for (const ref of [{ ...scope.cooperation, recordId: 'project-a2' }, { ...scope.cooperation, sourceId: 'source2' }, { ...scope.cooperation, originKey: 'wrong-origin' }]) await assert.rejects(readDirectorReview({ ...scope, cooperation: ref }));
});
