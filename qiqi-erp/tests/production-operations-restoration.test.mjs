import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const erpSource = await build({ entryPoints: ['src/server/customer-operations/erp-source.ts'], bundle: true,
  write: false, format: 'esm', platform: 'node',
  alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const { ERP_FIELD_TYPES } = await import(`data:text/javascript;base64,${Buffer.from(erpSource.outputFiles[0].text).toString('base64')}`);

const functions = {};
for (const name of ['read-operating-map', 'read-operating-summary', 'read-operating-workbench', 'read-operating-event']) {
  const out = await build({ entryPoints: [`src/server/functions/${name}.server.ts`], bundle: true, write: false,
    format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  functions[name] = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)).default;
}
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; delete globalThis.operatingTest; });
const account = { objectSlug: 'accounts', recordId: 'a', displayLabel: '中国华能', values: {} };
const quoteSlug = `quotes_${'a'.repeat(32)}`;
const quoteFields = ['name', 'quote_member_id', 'quote_state', 'quote_total_cents', 'quote_currency',
  'quote_saved_at', 'quote_valid_until', 'quote_opportunity_id', 'quote_source_id'];
function fixture({ settingsDenied = false, accountDenied = false, foreignEvent = false, foreignQuote = false } = {}) {
  const calls = [];
  globalThis.operatingTest = { getSetting: async key => {
    if (settingsDenied) throw new Error('setting_unavailable');
    if (key === 'customer-operations-snapshot-v1') return { revision: 0, value: null };
    return { revision: 1, value: { version: 1, sourceId: 'erp-source',
      fields: Object.fromEntries(Object.keys(ERP_FIELD_TYPES).map(k => [k, k])), customerCodes: { a: '02000010' } } };
  } };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, body, method: init.method ?? 'GET' });
    if (path.endsWith('/accounts/records/a')) return accountDenied ? Response.json({ code: 'not_found' }, { status: 404 }) : Response.json(account);
    if (path.endsWith('/accounts/records')) return Response.json({ items: [account], nextCursor: null });
    if (path.endsWith('/external-data/sources/erp-source/records/query')) {
      const values = Object.fromEntries(Object.entries(ERP_FIELD_TYPES).map(([k, t]) => [k, t === 'number' ? 0 : null]));
      Object.assign(values, { customerCode: '02000010', customerName: '中国华能', snapshotDate: '2026-10-09', contractGross: 600000 });
      return Response.json({ sourceId: 'erp-source', schemaHash: 'schema-v1', dataRevision: 1,
        fields: Object.entries(ERP_FIELD_TYPES).map(([fieldSlug, valueType]) => ({ fieldSlug, valueType })),
        items: [{ recordId: 'erp-a', revision: 1, values }], nextCursor: null });
    }
    if (path.endsWith('/business-truth/query')) return Response.json({ items: body.records.map(record => ({ record,
      data: { businessFacts: [{ title: '报价边界已明确', evidenceSummary: null, occurredAt: '2026-10-09', evidenceRefs: ['ref-a'] }],
        currentState: { text: '等待客户确认报价', evidenceRefs: ['ref-a'] }, ongoingStates: [], contactDynamics: [],
        hasMoreBusinessFacts: false, asOf: '2026-10-09', availability: { status: 'ready', reasons: [] } } })) });
    if (path.endsWith('/opportunities/records/query')) return Response.json({ items: [{ objectSlug: 'opportunities', recordId: 'o-a',
      displayLabel: '现场设备采购', values: { id: 'o-a', account_id: 'a', stage: 'quoting', amount: 84000 } }], nextCursor: null });
    if (path.endsWith('/objects/opportunities')) return Response.json({ fields: [{ fieldSlug: 'stage', options: [{ value: 'quoting', label: '报价中' }] }] });
    if (path.endsWith('/objects')) return Response.json({ items: [{ origin: 'custom', objectSlug: quoteSlug }] });
    if (path.endsWith(`/objects/${quoteSlug}`)) return Response.json({ object: { objectSlug: quoteSlug, origin: 'custom' },
      fields: quoteFields.map(fieldSlug => ({ fieldSlug, recordReadable: true, valueType: 'text', recordFilterOperators: ['eq', 'in'] })) });
    if (path.endsWith(`/${quoteSlug}/records/query`)) return Response.json({ items: [{ objectSlug: quoteSlug, recordId: 'q-a',
      values: { name: '报价保存版本', quote_member_id: foreignQuote ? 'member-other' : 'm1', quote_opportunity_id: 'o-a',
        quote_state: 'ready', quote_currency: 'CNY', quote_total_cents: '8400000', quote_saved_at: '2026-10-10T08:00:00Z' } }], nextCursor: null });
    if (['tasks', 'notes', 'activities'].some(s => path.endsWith(`/${s}/records/query`))) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/notes/n-a')) return Response.json({ id: { noteId: 'n-a' }, title: '普通笔记', content: '完整原文',
      relatedRecords: [{ objectSlug: 'accounts', recordId: foreignEvent ? 'b' : 'a' }], createdAt: '2026-10-10' });
    throw new Error(`unexpected:${path}`);
  };
  return calls;
}

test('恢复地图入口复用已授权客户目录，ERP快照不重复扫描客户', async () => {
  const calls = fixture(), value = await functions['read-operating-map']();
  assert.equal(value.directory.items[0].id, 'a'); assert.equal(value.erp.items[0].contractGross, 600000);
  assert.equal(calls.filter(c => c.path.endsWith('/accounts/records')).length, 1);
});
test('ERP设置失败保留可读地图；客户失权时拒绝详情与正文回读', async () => {
  fixture({ settingsDenied: true }); const map = await functions['read-operating-map']();
  assert.equal(map.directory.items[0].id, 'a'); assert.equal(map.erpFailed, true); assert.equal(map.erp, null);
  const calls = fixture({ accountDenied: true });
  await assert.rejects(functions['read-operating-event']({ accountId: 'a', recordId: 'n-a', kind: 'note' }));
  assert.ok(!calls.some(c => c.path.endsWith('/notes/n-a')));
});
test('摘要入口限制事实数量，保留商机但不提前读取报价或沟通正文', async () => {
  const calls = fixture(), value = await functions['read-operating-summary']();
  assert.equal(value.items[0].summaryOnly, true); assert.equal(value.items[0].opportunities[0].id, 'o-a');
  assert.equal(calls.find(c => c.path.endsWith('/business-truth/query')).body.factLimit, 2);
  assert.ok(!calls.some(c => c.path.endsWith('/notes/records/query') || c.path.includes(quoteSlug)));
});
test('单客户详情按真实商机关系与当前成员过滤报价，保留分单位精度', async () => {
  const calls = fixture(), value = await functions['read-operating-workbench']({ recordId: 'a' });
  assert.equal(value.items.length, 1); assert.equal(value.items[0].quoteStatus, 'ready');
  assert.equal(value.items[0].opportunities[0].quotes[0].totalCents, '8400000');
  const filter = calls.find(c => c.path.endsWith(`/${quoteSlug}/records/query`)).body.filter.$and;
  assert.deepEqual(filter[0], { field: 'quote_member_id', operator: 'eq', value: 'm1' });
  assert.deepEqual(filter[1].value, ['o-a']);
});
test('另一成员报价与另一客户正文不进入当前客户展示', async () => {
  fixture({ foreignQuote: true }); const value = await functions['read-operating-workbench']({ recordId: 'a' });
  assert.equal(value.items[0].quoteStatus, 'unavailable'); assert.deepEqual(value.items[0].opportunities[0].quotes, []);
  fixture({ foreignEvent: true });
  await assert.rejects(functions['read-operating-event']({ accountId: 'a', recordId: 'n-a', kind: 'note' }), /operating_event_customer_mismatch/);
});
test('正文补读按客户与精确记录关联回读，不触发任何业务写入', async () => {
  const calls = fixture(), event = await functions['read-operating-event']({ accountId: 'a', recordId: 'n-a', kind: 'note' });
  assert.equal(event.body, '完整原文'); assert.equal(event.id, 'n-a');
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET']);
});
