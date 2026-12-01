import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { parseIndex, projectEvent, projectCustomer } from '../src/server/customer-operations/model.ts';
import { actionFor, inQueue, historyChart } from '../src/app/operating-presentation.ts';

const functions = {};
for (const name of ['read-operating-customers', 'read-operating-customer', 'save-operating-record-index']) {
  const result = await build({ entryPoints: [`src/server/functions/${name}.server.ts`], bundle: true, write: false, format: 'esm',
    platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  functions[name] = (await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)).default;
}
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; delete globalThis.operatingTest; });
const account = id => ({ objectSlug: 'accounts', recordId: id, displayLabel: `客户${id}`, values: {
  summary_contact_count: 2, summary_activity_count: null, summary_open_opportunity_amount: 999999,
} });
const index = () => ({ version: 1, sourcePolicy: { crm: '固定经营情境；内部保留来源', erp: 'ERP采集快照' },
  customers: { a1: { noteIds: ['n1'], activityIds: ['v1'], taskIds: ['t1'] } } });
const event = (kind, id, accountId = 'a1') => ({ id: { workspaceId: 'workspace1', [`${kind}Id`]: id },
  relatedRecords: [{ objectSlug: 'accounts', recordId: accountId }], title: '经营摘要', content: '核实客户目标',
  activityType: 'meeting', summary: '沟通业务范围', description: '核实付款时间', dueAt: '2026-10-14T10:00:00Z',
  startsAt: '2026-10-08T02:00:00Z', createdAt: '2026-10-09T02:00:00Z', status: 'Todo' });
const eventRecord = (kind, id, accountId = 'a1') => {
  const e = event(kind, id, accountId);
  return { objectSlug: { note: 'notes', task: 'tasks', activity: 'activities' }[kind], recordId: id, displayLabel: e.title,
    values: { id, title: e.title, content: e.content, description: e.description, status: e.status,
      activity_type: e.activityType, summary: e.summary, starts_at: e.startsAt, due_at: e.dueAt,
      created_at: e.createdAt, related_records: e.relatedRecords } };
};
function fixture(options = {}) {
  const calls = [], saved = [], queries = [];
  globalThis.operatingTest = {
    getSetting: async () => ({ revision: 0, value: options.index ?? null }),
    setSetting: async (...args) => { saved.push(args); return { revision: 1 }; },
    requireWorkspaceAdmin: async () => { if (options.denyAdmin) throw new Error('admin_required'); },
  };
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const isQuery = parsed.pathname.endsWith('/records/query');
    assert.equal(init.method ?? 'GET', isQuery ? 'POST' : 'GET');
    calls.push(parsed.pathname + parsed.search);
    if (isQuery) queries.push({ object: parsed.pathname.split('/')[3], body: JSON.parse(init.body) });
    if (options.respond) return options.respond(parsed, init);
    if (isQuery) {
      const object = parsed.pathname.split('/')[3], kind = { notes: 'note', tasks: 'task', activities: 'activity' }[object];
      const ids = JSON.parse(init.body).filter.$and[0].value;
      return Response.json({ items: ids.map(id => eventRecord(kind, id, options.wrongAccount ? 'a2' : 'a1')), nextCursor: null });
    }
    if (parsed.pathname === '/v1/objects/accounts/records') {
      if (options.repeatCursor) return Response.json({ items: [account('a1')], nextCursor: 'same' });
      return Response.json({ items: Array.from({ length: 27 }, (_, i) => account(`a${i + 1}`)), nextCursor: null });
    }
    if (parsed.pathname.startsWith('/v1/objects/accounts/records/')) return Response.json(account(parsed.pathname.split('/').at(-1)));
    const group = parsed.pathname.split('/')[2];
    const kind = { notes: 'note', activities: 'activity', tasks: 'task' }[group];
    if (kind) return Response.json(event(kind, parsed.pathname.split('/').at(-1), options.wrongAccount ? 'a2' : 'a1'));
    throw new Error('unexpected_request');
  };
  return { calls, saved, queries };
}

test('读取全部27 CRM客户，不把未知活动补0，不把商机金额当回款', async () => {
  const f = fixture();
  const result = await functions['read-operating-customers']();
  assert.equal(result.items.length, 27);
  assert.equal(result.items[0].activityCount, null);
  assert.equal(result.items[0].contactCount, 2);
  assert.equal(result.accessBasis, 'app-grant');
  assert.equal('receivedAmount' in result.items[0], false);
  assert.equal(f.calls.length, 1);
});

test('基础目录先返回，不读取经营索引或动态；后续仅回读本次获权的指定客户', async () => {
  const initial = fixture({ index: index() });
  globalThis.operatingTest.getSetting = async () => { throw new Error('directory_must_not_read_index'); };
  const directory = await functions['read-operating-customers']({ directoryOnly: true });
  assert.equal(directory.items.length, 27);
  assert.ok(directory.items.every(c => c.contextRead === false && c.context === null));
  assert.equal(initial.calls.length, 1);
  const scoped = fixture({ index: index() });
  const loaded = await functions['read-operating-customers']({ recordIds: ['a2'] });
  assert.deepEqual(loaded.items.map(c => c.id), ['a2']);
  assert.equal(loaded.items[0].contextRead, true);
  assert.equal(scoped.calls.length, 1, '不读取本批以外客户的经营引用');
});

test('局部补齐仍重新核对客户可见范围，失权及非法范围不读取动态', async () => {
  const f = fixture({ index: index() });
  await assert.rejects(functions['read-operating-customers']({ recordIds: ['hidden-account'] }), /operating_account_unavailable/);
  assert.equal(f.calls.length, 1);
  for (const input of [{ recordIds: [] }, { recordIds: ['a1', 'a1'] }, { recordIds: ['../a1'] },
    { recordIds: Array.from({ length: 10 }, (_, i) => `a${i}`) }, { directoryOnly: true, recordIds: ['a1'] }, { directoryOnly: 'true' }]) {
    await assert.rejects(functions['read-operating-customers'](input), /scope_invalid/);
  }
  assert.equal(f.calls.length, 1);
});

test('重复游标拒绝交付截断客户目录', async () => {
  fixture({ repeatCursor: true });
  await assert.rejects(functions['read-operating-customers'](), /mapping_invalid_cursor/);
});

test('工作台回读笔记和行动，关联配置不能越过客户读取与动态关联检查', async () => {
  const f = fixture({ index: index() });
  const result = await functions['read-operating-customers']();
  assert.equal(result.items.find(c => c.id === 'a1').actions.length, 1);
  assert.equal(result.items.find(c => c.id === 'a2').actions.length, 0);
  assert.deepEqual(f.queries.map(q => q.object).sort(), ['notes', 'tasks']);
  assert.deepEqual(f.queries[0].body.filter.$and, [{ field: 'id', operator: 'in', value: ['n1'] }]);
  assert.ok(!f.calls.includes('/v1/notes/n1'));
  fixture({ index: index(), wrongAccount: true });
  await assert.rejects(functions['read-operating-customers'](), /customer_mismatch/);
  fixture({ index: index(), respond: p => p.pathname.includes('/notes/')
    ? Response.json({ code: 'denied' }, { status: 403 }) : p.pathname === '/v1/objects/accounts/records'
      ? Response.json({ items: [account('a1')], nextCursor: null }) : Response.json({ items: [eventRecord('task', 't1')], nextCursor: null }) });
  await assert.rejects(functions['read-operating-customers'](), /denied/);
});

test('81条经营记录只需两次批量查询，乱序响应仍按客户与引用正确归属', async () => {
  const configured = index();
  configured.customers = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [`a${i + 1}`, {
    noteIds: [`n${i + 1}`], activityIds: [], taskIds: [`t${i + 1}a`, `t${i + 1}b`],
  }]));
  let releaseNotes, tasksFinished = false;
  const slow = new Promise(resolve => { releaseNotes = resolve; });
  const f = fixture({ index: configured, respond: async (p, init) => {
    if (p.pathname === '/v1/objects/accounts/records') return Response.json({
      items: Array.from({ length: 27 }, (_, i) => account(`a${i + 1}`)), nextCursor: null,
    });
    const kind = p.pathname.includes('/notes/') ? 'note' : 'task';
    if (kind === 'note') await slow; else tasksFinished = true;
    const ids = JSON.parse(init.body).filter.$and[0].value;
    return Response.json({ items: [...ids].reverse().map(id => eventRecord(kind, id, `a${id.match(/\d+/)[0]}`)), nextCursor: null });
  } });
  const reading = functions['read-operating-customers']();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(tasksFinished, true, '笔记和待办两个资源批次并发读取');
    assert.equal(f.calls.length, 3, '1次客户目录及2次动态查询，不能退回81次单条读取');
  } finally { releaseNotes(); }
  const result = await reading;
  assert.equal(result.items.length, 27);
  for (let i = 1; i <= 27; i++) assert.deepEqual(result.items[i - 1].actions.map(a => a.id), [`t${i}a`, `t${i}b`]);
});

test('批量失权等待在途请求结束再拒绝；客户目录失权不读取索引引用', async () => {
  let release, finished = false, settled = false;
  const inflight = new Promise(resolve => { release = resolve; });
  const f = fixture({ index: index(), respond: async p => {
    if (p.pathname === '/v1/objects/accounts/records') return Response.json({ items: [account('a1')], nextCursor: null });
    if (p.pathname.includes('/notes/')) return Response.json({ code: 'denied' }, { status: 403 });
    await inflight; finished = true;
    return Response.json({ items: [eventRecord('task', 't1')], nextCursor: null });
  } });
  const reading = functions['read-operating-customers']();
  const rejected = assert.rejects(reading, /denied/);
  reading.then(() => { settled = true; }, () => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.length, 3); assert.equal(settled, false);
  } finally { release(); }
  await rejected; assert.equal(finished, true);
  const denied = fixture({ index: index(), respond: () => Response.json({ code: 'denied' }, { status: 403 }) });
  await assert.rejects(functions['read-operating-customers']());
  assert.equal(denied.calls.length, 1);
});

test('批量结果缺失、重复、多余或身份错误均拒绝交付，分页重复游标不冒充全量', async () => {
  for (const mode of ['missing', 'duplicate', 'extra', 'identity', 'cursor']) {
    fixture({ index: index(), respond: (p, init) => {
      if (p.pathname === '/v1/objects/accounts/records') return Response.json({ items: [account('a1')], nextCursor: null });
      const kind = p.pathname.includes('/notes/') ? 'note' : 'task', id = kind === 'note' ? 'n1' : 't1';
      let items = [eventRecord(kind, id)];
      if (kind === 'note') {
        if (mode === 'missing') items = [];
        if (mode === 'duplicate') items.push(items[0]);
        if (mode === 'extra') items.push(eventRecord(kind, 'unknown'));
        if (mode === 'identity') items[0].values.id = 'other';
      }
      return Response.json({ items, nextCursor: mode === 'cursor' && kind === 'note' ? 'same' : null });
    } });
    await assert.rejects(functions['read-operating-customers'](), /batch_|invalid_cursor/);
  }
});

test('超过100个引用按正式查询上限拆批，不截断或退回单条读取', async () => {
  const configured = index();
  configured.customers = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`a${i + 1}`, {
    noteIds: Array.from({ length: 20 }, (_, j) => `n${i + 1}_${j}`), activityIds: [], taskIds: [],
  }]));
  const f = fixture({ index: configured, respond: (p, init) => {
    if (p.pathname === '/v1/objects/accounts/records') return Response.json({ items: Array.from({ length: 6 }, (_, i) => account(`a${i + 1}`)), nextCursor: null });
    const body = JSON.parse(init.body), ids = body.filter.$and[0].value;
    assert.equal(body.limit, 100); assert.ok(ids.length <= 100);
    return Response.json({ items: ids.map(id => eventRecord('note', id, `a${id.match(/\d+/)[0]}`)), nextCursor: null });
  } });
  const result = await functions['read-operating-customers']();
  assert.equal(result.items.length, 6);
  assert.deepEqual(f.queries.map(q => q.body.filter.$and[0].value.length), [100, 20]);
  assert.equal(f.calls.length, 3);
});

test('普通笔记保留原文；角色切换选择实际行动，不将已完成或未知状态算作待办', () => {
  const note = { id: 'n1', kind: 'note', title: '客户经营摘要与下一步', date: '2026-10-09',
    body: '客户成功目标：减少对账返工\n目标状态：待客户确认\n价值验证：尚未联合复盘\n关键角色：财务接口人\n10月8日变化：尚未确定付款日', status: null };
  const tasks = [{ id: 't1', kind: 'task', title: '客户·销售经营跟进', body: '协调付款安排', date: '2026-10-14', status: 'Todo' },
    { id: 't2', kind: 'task', title: '客户·客户成功复盘', body: '核实验收目标', date: '2026-10-16', status: 'In Progress' }];
  const customer = { ...projectCustomer(account('a1')), actions: tasks };

  assert.equal(actionFor(customer, 'sales').id, 't1');
  assert.equal(actionFor(customer, 'cs').id, 't2');
  assert.ok(inQueue(customer, 'week', Date.parse('2026-10-10')));
  assert.ok(inQueue(customer, 'coordinate', Date.parse('2026-10-10')));
  assert.equal(inQueue({ ...customer, actions: tasks.map(t => ({ ...t, status: 'Complete' })) }, 'week', Date.parse('2026-10-10')), false);
  assert.equal(inQueue({ ...customer, actions: tasks.map(t => ({ ...t, status: null })) }, 'week', Date.parse('2026-10-10')), false);
  const chart = historyChart([note, ...tasks, { ...tasks[0], id: 'v1', kind: 'activity', date: '2026-09-24' }]);
  assert.deepEqual(chart.labels, ['2026-09', '2026-10']);
  assert.deepEqual(chart.series[0].values, [1, 0]);
  assert.deepEqual(chart.series[1].values, [0, 2]);
});

test('未配置经营记录时说明覆盖未知，不请求其他客户记录', async () => {
  const f = fixture();
  const result = await functions['read-operating-customer']({ recordId: 'a1' });
  assert.equal(result.historyCoverage, 'not-configured');
  assert.deepEqual(result.events, []);
  assert.equal(f.calls.length, 1);
});

test('仅按关联ID回读当前客户的三类原始记录，保留来源与任务截止时间', async () => {
  fixture({ index: index() });
  const result = await functions['read-operating-customer']({ recordId: 'a1' });
  assert.equal(result.events.length, 3);
  assert.equal(result.events.find(e => e.kind === 'task').date, '2026-10-14T10:00:00Z');
  assert.equal(result.sourcePolicy.crm, index().sourcePolicy.crm);
  assert.equal(result.historyCoverage, 'indexed');
});

test('客户无权、API返回身份错误或动态改关联，均拒绝交付', async () => {
  fixture({ respond: () => Response.json({ code: 'not_found' }, { status: 404 }) });
  await assert.rejects(functions['read-operating-customer']({ recordId: 'a1' }));
  fixture({ respond: () => Response.json(account('a2')) });
  await assert.rejects(functions['read-operating-customer']({ recordId: 'a1' }), /identity_mismatch/);
  fixture({ index: index(), wrongAccount: true });
  await assert.rejects(functions['read-operating-customer']({ recordId: 'a1' }), /customer_mismatch/);
});

test('索引保存先检查管理员和版本，失败前不写配置', async () => {
  const denied = fixture({ denyAdmin: true });
  await assert.rejects(functions['save-operating-record-index']({ index: index(), expectedRevision: 0 }), /admin_required/);
  assert.equal(denied.calls.length, 0); assert.equal(denied.saved.length, 0);
  const stale = fixture();
  await assert.rejects(functions['save-operating-record-index']({ index: index(), expectedRevision: 2 }), /revision_changed/);
  assert.equal(stale.calls.length, 0); assert.equal(stale.saved.length, 0);
});

test('索引全部关联核对成功才条件写入，动态失权不保存', async () => {
  const wrong = fixture({ wrongAccount: true });
  await assert.rejects(functions['save-operating-record-index']({ index: index(), expectedRevision: 0 }), /customer_mismatch/);
  assert.equal(wrong.saved.length, 0);
  const good = fixture();
  const result = await functions['save-operating-record-index']({ index: index(), expectedRevision: 0 });
  assert.equal(result.customerCount, 1);
  assert.equal(good.saved.length, 1);
  assert.equal(good.saved[0][0], 'customer-operations-record-index');
  assert.deepEqual(good.saved[0][2], { expectedRevision: 0 });
});

test('重复动态引用、损坏索引及不匹配资源ID不能进入经营事件', () => {
  const bad = index(); bad.customers.a2 = { noteIds: ['n1'], activityIds: [], taskIds: [] };
  assert.throws(() => parseIndex(bad), /duplicate/);
  assert.throws(() => projectEvent(event('note', 'n2'), 'note', 'n1', 'a1'), /customer_mismatch/);
  assert.throws(() => projectCustomer({ ...account('a1'), objectSlug: 'opportunities' }), /account_invalid/);
  assert.equal(parseIndex(null), null);
});
