import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  readDirectoryUsers, readIdentity, readMinute, readMinuteMetadata, readMinuteTranscript, searchMinutes,
  searchMinutesInWindow, transcriptRecordingTime,
} from '../src/server/feishu.ts';
import { bindMember } from '../src/server/member-links.ts';

const minuteToken = 'a'.repeat(24);
const origin = 'https://open.feishu.cn';

test('批量成员详情遵循飞书人数与 Runner URL 上限，只返回请求内的有效成员', async t => {
  const ids = Array.from({ length: 100 }, (_, index) => `ou_${String(index).padStart(32, '0')}`);
  const requested = [];
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    assert.equal(target.pathname, '/open-apis/contact/v3/users/batch');
    assert.equal(init.headers.authorization, 'Bearer fixture-workspace-token');
    const batch = target.searchParams.getAll('user_ids');
    assert.ok(batch.length > 0 && batch.length <= 50 && url.length <= 2048);
    requested.push(...batch);
    return Response.json({ code: 0, data: { items: [
      ...batch.toReversed().filter(id => id !== ids[0]).map(open_id => ({ open_id, name: '测试成员',
        ...(open_id === ids[1] ? { status: { is_resigned: true } } : {}) })),
      { open_id: 'ou_unrequested', name: '未请求成员' },
    ] } });
  });
  const people = await readDirectoryUsers('fixture-workspace-token', [...ids, ids[2]]);
  assert.deepEqual(requested, ids);
  assert.deepEqual(people.map(person => person.openId), ids.slice(2));
  assert.equal(fetch.mock.callCount(), 3);
});

test('只向飞书官方地址使用个人凭据并读取转写', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).origin, origin);
    assert.deepEqual(init.headers, { authorization: 'Bearer fixture-user' });
    assert.equal(init.redirect, 'manual');
    if (url.includes('/authen/v1/user_info')) {
      return Response.json({ code: 0, data: { open_id: 'ou_example', tenant_key: 'test-tenant' } });
    }
    if (url.includes('/transcript?')) return new Response('这是一段测试转写。');
    return Response.json({ code: 0, data: { minute: { token: minuteToken, title: '测试妙记' } } });
  });
  await assert.rejects(() => readMinute(`https://evil.invalid/minutes/${minuteToken}`, 'fixture-user'), {
    message: 'feishu_minute_source_invalid',
  });
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await readIdentity('fixture-user'), { openId: 'ou_example', tenantKey: 'test-tenant' });
  const result = await readMinute(`https://meetings.feishu.cn/minutes/${minuteToken}`, 'fixture-user');
  assert.equal(result.preview, '这是一段测试转写。');
  assert.equal(fetch.mock.callCount(), 3);
});

test('飞书以 HTTP 200 返回的转写权限错误不会作为正文', async t => {
  t.mock.method(globalThis, 'fetch', async url => url.includes('/transcript?')
    ? Response.json({ code: 2091005, msg: 'fixture-private-error' })
    : Response.json({ code: 0, data: { minute: { token: minuteToken, title: '测试妙记' } } }));
  await assert.rejects(() => readMinute(minuteToken, 'fixture-user'), { message: 'feishu_permission_denied' });
});

test('妙记元数据只请求详情，归属不符时不导出转写', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, `${origin}/open-apis/minutes/v1/minutes/${minuteToken}?user_id_type=open_id`);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.authorization, 'Bearer fixture-user');
    return Response.json({ code: 0, data: { minute: { token: minuteToken, title: '测试妙记', owner_id: 'ou_fixture' } } });
  });

  assert.deepEqual(await readMinuteMetadata(minuteToken, 'fixture-user', 'ou_fixture'), {
    token: minuteToken, title: '测试妙记',
  });
  assert.equal(fetch.mock.callCount(), 1);

  await assert.rejects(() => readMinuteTranscript(minuteToken, 'fixture-user', 'ou_other'), {
    message: 'feishu_minute_owner_mismatch',
  });
  assert.equal(fetch.mock.callCount(), 2);
});

test('妙记列表沿本人凭据读取和分页，不把搜索卡片或失效权限当作可导入项', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-11-06T02:00:00Z'));
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    assert.equal(target.origin, origin);
    assert.equal(target.pathname, '/open-apis/minutes/v1/minutes/search');
    assert.equal(init.headers.authorization, 'Bearer fixture-user');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { filter: { owner_ids: ['ou_fixture'], create_time: {
      start_time: '2026-10-30T16:00:00.000Z', end_time: '2026-11-06T15:59:59.000Z',
    } }, sorter: 'create_time_desc' });
    if (target.searchParams.get('page_token')) {
      assert.equal(target.searchParams.get('page_token'), 'opaque+page=');
      return new Response(null, { status: 403 });
    }
    return Response.json({ code: 0, data: { items: [
      { token: minuteToken, display_info: '产品<em>周会</em> &lt;b&gt;关键词:&lt;/b&gt; 跟进 所有者: 本人 开始时间: 2026.11.06 09:58:59 时长: 1 分 38 秒', meta_data: { app_link: 'https://example.invalid/private' } },
      { token: 'invalid-token', display_info: '无效资料' },
    ], has_more: true, page_token: 'opaque+page=' } });
  });
  const page = await searchMinutes('fixture-user', 'ou_fixture', '');
  assert.deepEqual(page, { items: [{ source: minuteToken, label: '产品周会', startedAt: '2026.11.06 09:58', duration: '1 分 38 秒' }], nextPage: 'opaque+page=' });
  await assert.rejects(() => searchMinutes('fixture-user', 'ou_fixture', '', page.nextPage), { message: 'feishu_permission_denied' });
  assert.equal(fetch.mock.callCount(), 2);
});

test('固定窗口的本人妙记搜索跨北京时间零点重试时保留查询范围和分页游标', async t => {
  const start = '2026-11-05T16:00:00.000Z';
  const end = '2026-11-06T15:59:00.000Z';
  let now = Date.parse('2026-11-06T15:59:59Z');
  t.mock.method(Date, 'now', () => now);
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    assert.equal(target.origin, origin);
    assert.equal(target.pathname, '/open-apis/minutes/v1/minutes/search');
    assert.equal(target.searchParams.get('page_size'), '15');
    assert.equal(target.searchParams.get('user_id_type'), 'open_id');
    assert.equal(init.headers.authorization, 'Bearer fixture-user');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), {
      filter: { owner_ids: ['ou_fixture'], create_time: { start_time: start, end_time: end } },
      sorter: 'create_time_desc', query: '周会',
    });
    const pageToken = target.searchParams.get('page_token');
    pages.push(pageToken);
    if (!pageToken) return Response.json({ code: 0, data: { has_more: true, page_token: 'opaque+page=' } });
    if (pages.length === 2) return new Response(null, { status: 503 });
    return Response.json({ code: 0, data: { items: [{ token: minuteToken }] } });
  });

  const search = {
    createdFrom: Date.parse(start), createdThrough: Date.parse(end), query: '周会',
  };
  await assert.rejects(() => searchMinutesInWindow('fixture-user', 'ou_fixture', {
    ...search, createdFrom: search.createdThrough + 1,
  }), { message: 'feishu_minute_search_window_invalid' });
  await assert.rejects(() => searchMinutesInWindow('fixture-user', '', search), { message: 'feishu_identity_invalid' });
  assert.deepEqual(pages, []);

  const firstPage = await searchMinutesInWindow('fixture-user', 'ou_fixture', search);
  const next = { ...search, pageToken: firstPage.nextPage };
  await assert.rejects(() => searchMinutesInWindow('fixture-user', 'ou_fixture', next), {
    message: 'feishu_request_failed',
  });
  now = Date.parse('2026-11-06T16:00:00Z');
  const retried = await searchMinutesInWindow('fixture-user', 'ou_fixture', next);
  assert.deepEqual(retried, { items: [{ source: minuteToken, label: '飞书妙记' }], nextPage: null });
  assert.deepEqual(pages, [null, 'opaque+page=', 'opaque+page=']);
});

test('只从飞书录制页眉提取可核实的会议时间', () => {
  assert.deepEqual(transcriptRecordingTime('2026-11-06 09:58:59 CST|1分钟 38秒\r\n关键词:'), {
    startsAt: '2026-11-06T01:58:59.000Z', endsAt: '2026-11-06T02:00:37.000Z',
  });
  assert.equal(transcriptRecordingTime('2026-02-30 09:58:59 CST|38秒'), null);
  assert.equal(transcriptRecordingTime('其他内容\n2026-11-06 09:58:59 CST|38秒'), null);
  assert.equal(transcriptRecordingTime('2026-11-06 09:58:59 UTC|38秒'), null);
});

test('成员首次绑定创建映射，重复绑定保持同一关系，冲突不会改绑', async t => {
  const sets = new Map();
  const links = new Map();
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    assert.equal(target.origin, 'https://api-clm.77hub.com');
    if (target.pathname === '/v1/link-sets' && init.method === 'GET') {
      assert.equal(target.searchParams.get('owner'), 'owned');
      const set = sets.get(target.searchParams.get('key'));
      return Response.json({ items: set ? [set] : [] });
    }
    if (target.pathname === '/v1/link-sets' && init.method === 'POST') {
      assert.ok(init.headers['idempotency-key']);
      const { key, externalTenantId, externalSystemKey, externalType, localType } = JSON.parse(init.body);
      assert.deepEqual([externalSystemKey, externalType, localType.kind], ['feishu', 'open_id', 'member']);
      const set = { id: `set-${sets.size}`, externalTenantId };
      sets.set(key, set);
      return Response.json(set);
    }
    const [, setId, action] = /^\/v1\/link-sets\/([^/]+)\/(lookup|links)$/.exec(target.pathname) ?? [];
    assert.ok(setId && action);
    if (action === 'lookup') {
      const link = links.get(setId);
      return link && (link.localId === target.searchParams.get('localId') || link.externalId === target.searchParams.get('externalId'))
        ? Response.json(link) : new Response(null, { status: 404 });
    }
    assert.ok(init.headers['idempotency-key']);
    assert.equal(init.method, 'POST');
    const link = JSON.parse(init.body);
    links.set(setId, link);
    return Response.json(link);
  });

  const identity = { tenantKey: 'enterprise-a', openId: 'ou_same' };
  await bindMember('member-a', identity);
  await bindMember('member-a', identity);
  await assert.rejects(() => bindMember('member-a', { ...identity, openId: 'ou_different' }), { message: 'feishu_member_link_conflict' });
  await assert.rejects(() => bindMember('member-b', identity), { message: 'feishu_member_link_conflict' });
  assert.deepEqual([...links.values()], [{ localId: 'member-a', externalId: 'ou_same' }]);
  assert.equal(fetch.mock.calls.filter(({ arguments: [, init] }) => init.method === 'POST').length, 2);

  await bindMember('member-b', { ...identity, tenantKey: 'enterprise-b' });
  assert.equal(sets.size, 2);
  assert.deepEqual(links.get('set-1'), { localId: 'member-b', externalId: 'ou_same' });
});
