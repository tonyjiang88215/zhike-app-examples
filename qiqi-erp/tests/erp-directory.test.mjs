import assert from 'node:assert/strict';
import test from 'node:test';
import { createDirectory } from '../src/server/erp/directory.ts';
import { ERP_API_ORIGIN, ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { gqlListResult, parseGraphqlListQuery, v1Error, v1Ok } from './helpers/graphql-mock.mjs';

const token = 'fixture-only-token';
const user = { id: 'ERP-U1', code: '001', name: '测试人员', statusId: 'UserStatus.incumbent',
  isBizUser: true, isLoginUser: true, mobile: '13800000000', email: 'user@example.com', disabledTime: null,
  department: { id: 'ERP-D1', code: 'D001', name: '测试部门' } };
const envelope = (list, count = list.length) => v1Ok(gqlListResult(list, count));

function fixture(reply = () => envelope([user], 21)) {
  const requests = [];
  const directory = createDirectory({ getToken: () => token, fetchImpl: async (url, init) => {
    requests.push({ url, init });
    return reply(url, init);
  } });
  return { directory, requests };
}

test('人员查询使用固定 OAuth 接口、字段和偏移分页，只投影匹配所需联系方式', async () => {
  const f = fixture(() => envelope([{ ...user, idNumber: 'must-not-leak' }], 41));
  const result = await f.directory.listPeople({ offset: 20, limit: 20 });
  const { url, init } = f.requests[0];
  assert.equal(url, `${ERP_API_ORIGIN}/erx/api/v1/graphql`);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${token}`);
  assert.equal(init.redirect, 'manual');
  const query = parseGraphqlListQuery(JSON.parse(init.body));
  assert.equal(query.objectType, 'User');
  assert.equal(query.firstResult, 20);
  assert.equal(query.maxResult, 20);
  assert.ok(!query.fields.includes('idNumber'));
  assert.ok(query.fields.includes('mobile'));
  assert.ok(query.fields.includes('email'));
  assert.deepEqual(result, { items: [user], total: 41, nextOffset: 21 });
  assert.ok(!JSON.stringify(result).includes('must-not-leak'));
  assert.ok(!JSON.stringify(result).includes(token));
});

test('规则复验只允许姓名、手机号和邮箱的精确条件', async () => {
  const f = fixture(() => envelope([user]));
  await f.directory.listLoginPeopleByRule('mobile', '13800000000', { offset: 0, limit: 20 });
  await f.directory.listLoginPeopleByRule('email', "A'B@example.com", { offset: 0, limit: 20 });
  const queries = f.requests.map(({ init }) => parseGraphqlListQuery(JSON.parse(init.body)));
  assert.equal(queries[0].criteriaStr, 'isLoginUser = true and mobile = :value');
  assert.equal(queries[0].variables.value, '13800000000');
  assert.equal(queries[1].criteriaStr, 'isLoginUser = true and email = :value');
  assert.equal(queries[1].variables.value, "A'B@example.com");
  assert.throws(() => f.directory.listLoginPeopleByRule('department', 'D1'), { message: 'qiqi_invalid_query' });
});

test('部门规则复验只按名称精确查询，不退化为模糊搜索', async () => {
  const row = { id: 'ERP-D1', code: 'D001', name: '研发部', disabledTime: null, parent: null };
  const f = fixture(() => envelope([row]));
  assert.deepEqual(await f.directory.listDepartmentsByName(" 研'发部 ", { offset: 0, limit: 20 }), {
    items: [row], total: 1, nextOffset: null,
  });
  const query = parseGraphqlListQuery(JSON.parse(f.requests[0].init.body));
  assert.equal(query.objectType, 'Department');
  assert.equal(query.criteriaStr, 'name = :value');
  assert.equal(query.variables.value, "研'发部");
});

test('已离职人员仍按 ID 回显；未知人员返回 null', async () => {
  const former = { ...user, statusId: 'UserStatus.resignation', isBizUser: false };
  const f = fixture(() => envelope([former]));
  assert.deepEqual(await f.directory.getPerson(user.id), former);
  const query = parseGraphqlListQuery(JSON.parse(f.requests[0].init.body));
  assert.equal(query.criteriaStr, 'id = :id');
  assert.equal(query.variables.id, 'ERP-U1');
  assert.equal(query.maxResult, 2);
  assert.equal(await fixture(() => envelope([])).directory.getPerson('missing'), null);
});

test('ERP ID 支持历史方括号，不允许引号或转义字符进入查询', async () => {
  const f = fixture(() => envelope([{ ...user, id: 'KBJG]03V' }]));
  assert.equal((await f.directory.getPerson('KBJG]03V')).id, 'KBJG]03V');
  for (const id of ["x' or '1'='1", 'bad\\id', ' bad', '', 'a'.repeat(65)]) {
    await assert.rejects(f.directory.getPerson(id), { message: 'qiqi_invalid_id' });
  }
  assert.equal(f.requests.length, 1);
});

test('非法分页和通配输入拒绝后不发请求', async () => {
  const f = fixture();
  for (const input of [{ limit: 0 }, { limit: 101 }, { offset: -1 }, { offset: 1.5 }, { token: 'injected' }, null]) {
    await assert.rejects(f.directory.listPeople(input), { message: 'qiqi_invalid_query' });
  }
  for (const query of ['%', '_', 'a\\b', '\u0000']) await assert.rejects(f.directory.listPeople({ query }), { message: 'qiqi_invalid_search_characters' });
  assert.equal(f.requests.length, 0);
});

test('姓名编码搜索固定字段、参数化绑定且保留分页', async () => {
  const f = fixture(() => envelope([]));
  await f.directory.listPeople({ query: " x' or '1'='1 ", offset: 20 });
  const query = parseGraphqlListQuery(JSON.parse(f.requests[0].init.body));
  assert.equal(query.criteriaStr, '(name like :searchPattern or code like :searchPattern)');
  assert.equal(query.variables.searchPattern, "%x' or '1'='1%");
  assert.equal(query.firstResult, 20);
  await f.directory.listDepartments({ query: '研发' });
  const departmentQuery = parseGraphqlListQuery(JSON.parse(f.requests[1].init.body));
  assert.equal(departmentQuery.objectType, 'Department');
  assert.equal(departmentQuery.criteriaStr, '(name like :searchPattern or code like :searchPattern)');
  assert.equal(departmentQuery.variables.searchPattern, '%研发%');
});

test('HTTP 失败和业务失败不能伪装成空名单，错误不保留响应正文', async () => {
  for (const status of [401, 403, 500]) {
    await assert.rejects(fixture(() => new Response(token, { status })).directory.listPeople(), error => {
      assert.equal(error.message, 'qiqi_http_error');
      assert.equal(error.status, status);
      assert.ok(!JSON.stringify(error).includes(token));
      return true;
    });
  }
  const replies = [
    () => v1Error('VALIDATION_ERROR', null, token, 422),
    () => Response.json({ unexpected: true }),
    () => new Response('not-json', { status: 200 }),
    () => v1Ok(gqlListResult([], -1)),
    () => v1Ok(gqlListResult([{ id: user.id }], 1)),
  ];
  for (const makeReply of replies) await assert.rejects(fixture(makeReply).directory.listPeople(), error => {
    assert.ok(error.message.startsWith('qiqi_'));
    assert.ok(!JSON.stringify(error).includes(token));
    return true;
  });
});

test('详情返回错误 ID 或重复 ID 必须失败', async () => {
  await assert.rejects(fixture(() => envelope([{ ...user, id: 'wrong' }])).directory.getPerson(user.id), { message: 'qiqi_identity_mismatch' });
  await assert.rejects(fixture(() => envelope([user, user])).directory.getPerson(user.id), { message: 'qiqi_identity_mismatch' });
});

test('空页与畸形分页分开，不会生成无限下一页', async () => {
  assert.deepEqual(await fixture(() => envelope([], 0)).directory.listPeople(), { items: [], total: 0, nextOffset: null });
  await assert.rejects(fixture(() => envelope([], 10)).directory.listPeople(), { message: 'qiqi_invalid_page' });
});

test('Connection 只返回非敏感租户身份；部门投影保留父级', async () => {
  const f = fixture((url) => url.endsWith('/userinfo')
    ? Response.json({ tenant_id: 'ERP-T1', tenant_name: '测试ERP租户', user_id: 'private-user', access_token: token })
    : envelope([{ id: 'ERP-D1', code: 'D001', name: '测试部门', parent: null, disabledTime: null, payroll: 'private' }]));
  assert.deepEqual(await f.directory.getContext(), { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'ERP-T1', externalTenantName: '测试ERP租户' });
  assert.deepEqual((await f.directory.listDepartments()).items[0], { id: 'ERP-D1', code: 'D001', name: '测试部门', parent: null, disabledTime: null });
  assert.equal(f.requests[0].init.method, 'GET');
});

test('网络失败不暴露上游异常中的凭据', async () => {
  const f = fixture(() => { throw new Error(token); });
  await assert.rejects(f.directory.listPeople(), error => error.message === 'qiqi_transport_error' && !error.cause);
});

test('手动重定向模式拒绝 3xx，不请求 Location 也不泄露凭据', async () => {
  const f = fixture(() => new Response(null, { status: 302, headers: { Location: 'https://untrusted.invalid' } }));
  await assert.rejects(f.directory.getContext(), error => error.message === 'qiqi_http_error' && error.status === 302);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].init.redirect, 'manual');
});


test('系统用户候选在 ERP 查询端过滤，搜索和50条分页保留；回显与全量目录不受影响', async () => {
  const f = fixture(() => envelope([]));
  await f.directory.listLoginPeople({ limit: 50 });
  await f.directory.listLoginPeople({ query: "张'三", offset: 50, limit: 50 });
  await f.directory.getPerson('old-user');
  await f.directory.listPeople({ limit: 100 });
  const queries = f.requests.map(({ init }) => parseGraphqlListQuery(JSON.parse(init.body)));
  assert.equal(queries[0].criteriaStr, 'isLoginUser = true');
  assert.equal(queries[0].maxResult, 50);
  assert.equal(queries[1].criteriaStr, 'isLoginUser = true and (name like :searchPattern or code like :searchPattern)');
  assert.equal(queries[1].variables.searchPattern, "%张'三%");
  assert.equal(queries[1].firstResult, 50);
  assert.equal(queries[1].maxResult, 50);
  assert.equal(queries[2].criteriaStr, 'id = :id');
  assert.equal(queries[2].variables.id, 'old-user');
  assert.equal(queries[3].criteriaStr, 'id is not null');
});

test('登录资格只通过查询条件证明，不请求企企不支持的 isLoginUser 投影字段', async () => {
  const row = { ...user };
  delete row.isLoginUser;
  const f = fixture(() => envelope([row]));
  const person = await f.directory.getLoginPerson(row.id);
  const query = parseGraphqlListQuery(JSON.parse(f.requests[0].init.body));
  assert.equal(query.criteriaStr, 'isLoginUser = true and id = :id');
  assert.equal(query.variables.id, 'ERP-U1');
  assert.equal(query.fields.includes('isLoginUser'), false);
  assert.equal(person.isLoginUser, true);
});

test('平台连接层的具体原因原样透出，不被压成笼统的 qiqi_connection_unavailable', async () => {
  // 四个码分别对应"重连 / 找 Console 配置 / 等平台 / 空凭据"，界面要靠它给出可操作提示。
  const failing = code => createDirectory({
    getToken: () => { const error = new Error(code); error.code = code; throw error; },
    fetchImpl: async () => { throw new Error('不应发出请求'); } });
  for (const code of ['connection_not_configured', 'connection_not_connected',
    'connection_credential_unavailable', 'connection_temporarily_unavailable']) {
    await assert.rejects(failing(code).listPeople(), { message: code });
  }
  // 认不出的原因仍归并为笼统码，不把任意异常文本当错误码。
  await assert.rejects(createDirectory({ getToken: () => { throw new Error('boom'); },
    fetchImpl: async () => { throw new Error('不应发出请求'); } }).listPeople(), { message: 'qiqi_connection_unavailable' });
  // 平台交付空凭据等价于"凭据不可用"。
  await assert.rejects(createDirectory({ getToken: () => '', fetchImpl: async () => { throw new Error('不应发出请求'); } }).listPeople(),
    { message: 'connection_credential_unavailable' });
});

test('按 ID 批量读取合并为一次查询，去重后不重复取数', async () => {
  // 页面只需回显已绑定条目，此前为取几个名字要串行翻遍整个目录（100/页）。
  const f = fixture(() => envelope([user]));
  const found = await f.directory.getPeople([user.id, user.id, 'ERP-U2']);
  const query = parseGraphqlListQuery(JSON.parse(f.requests[0].init.body));
  assert.equal(query.criteriaStr, 'id in :ids');
  assert.deepEqual(query.variables.ids, ['ERP-U1', 'ERP-U2']);
  assert.equal(query.firstResult, 0);
  assert.equal(query.maxResult, 2);
  assert.equal(f.requests.length, 1);
  assert.equal(found.get(user.id).name, '测试人员');
  assert.equal(found.has('ERP-U2'), false);
});

test('批量读取按接口页上限分块，请求数不多于原来的全量翻页', async () => {
  const ids = Array.from({ length: 250 }, (_, index) => `ERP-U${index}`);
  const f = fixture(() => envelope([]));
  assert.equal((await f.directory.getPeople(ids)).size, 0);
  assert.deepEqual(f.requests.map(({ init }) => parseGraphqlListQuery(JSON.parse(init.body)).maxResult), [100, 100, 50]);
  // 250 个 ID 走 3 次；全量翻页同样规模需要 3 页，等于或优于原方案。
  assert.equal(f.requests.length, 3);
});

test('批量读取拒绝越界与跨块重复的返回行，空输入不发请求', async () => {
  await assert.rejects(fixture(() => envelope([{ ...user, id: 'OTHER' }])).directory.getPeople([user.id]),
    { message: 'qiqi_identity_mismatch' });
  const ids = Array.from({ length: 101 }, (_, index) => `ERP-U${index}`);
  const f = fixture(() => envelope([{ ...user, id: ids[0] }]));
  await assert.rejects(f.directory.getPeople(ids), { message: 'qiqi_identity_mismatch' });
  await assert.rejects(fixture().directory.getPeople(["x' or '1'='1"]), { message: 'qiqi_invalid_id' });
  const empty = fixture();
  assert.equal((await empty.directory.getPeople([])).size, 0);
  assert.equal(empty.requests.length, 0);
});
