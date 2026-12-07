import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { ZHIKE_API_ORIGIN, ZHIKE_OPEN_API_BASE } from '../src/server/platform-endpoints.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { gqlListResult, parseGraphqlListQuery, v1Ok } from './helpers/graphql-mock.mjs';

const OPEN_API_PATH = new URL(ZHIKE_OPEN_API_BASE).pathname;

async function functionUnderTest(name) {
  const built = await build({ entryPoints: [`src/server/functions/${name}.server.ts`], bundle: true,
    write: false, format: 'esm', platform: 'node', alias: {
      '@77-zhike/app-sdk/server': resolve('tests/helpers/runtime-sdk.mjs'),
    } });
  return (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)).default;
}

const preview = await functionUnderTest('preview-member-rule-mappings');
const confirm = await functionUnderTest('confirm-member-rule-mapping');
const envelope = list => v1Ok(gqlListResult(list));
const person = (id, name, disabledTime = null, mobile = null, email = null) => ({ id, name, code: id,
  statusId: 'UserStatus.incumbent', isBizUser: true, mobile, email, disabledTime, department: null });

function fixture() {
  const state = {
    members: [
      { id: 'm1', displayName: '王明', status: 'active', mobile: '+8613800000001', primaryEmailAddress: 'wang@example.com' },
      { id: 'm2', displayName: '张三', status: 'active', mobile: '+8613800000002', primaryEmailAddress: 'zhang@example.com' },
    ],
    people: [person('p1', '王明'), person('p2', '张三')], links: [], writes: 0, tenantId: 'tenant-1',
    admin: true, membersScopeAllowed: true, idpsOffline: false,
  };
  globalThis.qiqiRuntimeTest = { requireWorkspaceAdmin: async () => {
    if (!state.admin) throw Object.assign(new Error('forbidden'), { code: 'forbidden', status: 403 });
  } };
  globalThis.fetch = async (url, init = {}) => {
    const target = new URL(String(url));
    if (target.pathname === '/idps/userinfo') {
      if (state.idpsOffline) throw new Error('erp_offline');
      return Response.json({ tenant_id: state.tenantId, tenant_name: '企企租户' });
    }
    if (target.pathname === '/erx/api/v1/graphql') {
      const query = parseGraphqlListQuery(JSON.parse(init.body));
      if (query.objectType !== 'User') throw new Error('unexpected_erp_object');
      let rows = state.people;
      const value = query.variables.value ?? query.variables.id;
      const search = query.variables.searchPattern?.replace(/^%|%$/g, '');
      const exactRule = /(name|mobile|email) = :value/u.exec(query.criteriaStr ?? '');
      if (query.criteriaStr?.includes('id = :id') && typeof value === 'string') {
        rows = rows.filter(item => item.id === value);
      } else if (exactRule && typeof value === 'string') {
        rows = rows.filter(item => item[exactRule[1]] === value);
      } else if (search) {
        rows = rows.filter(item => item.name.includes(search));
      }
      return envelope(rows.slice(query.firstResult, query.firstResult + query.maxResult));
    }
    if (target.origin !== ZHIKE_API_ORIGIN) throw new Error(`unexpected_origin:${target.origin}`);
    if (target.pathname === `${OPEN_API_PATH}/members`) {
      if (!state.membersScopeAllowed) return Response.json({ code: 'insufficient_scope' }, { status: 403 });
      const name = target.searchParams.get('name');
      const mobile = target.searchParams.get('mobile');
      const email = target.searchParams.get('primaryEmailAddress');
      const status = target.searchParams.get('status') ?? 'active';
      return Response.json({ items: state.members.filter(item => item.status === status
        && (!name || item.displayName.includes(name)) && (!mobile || item.mobile === mobile)
        && (!email || item.primaryEmailAddress?.toLowerCase() === email.toLowerCase())), nextCursor: null });
    }
    if (target.pathname.startsWith(`${OPEN_API_PATH}/members/`)) {
      const id = target.pathname.split('/').at(-1);
      const member = state.members.find(item => item.id === id);
      return member ? Response.json(member) : Response.json({ code: 'not_found' }, { status: 404 });
    }
    if (target.pathname === `${OPEN_API_PATH}/link-sets`) return Response.json({ items: [{
      id: 'set-1', key: 'qiqi-personnel', name: '企企人员映射', localType: { kind: 'member' },
      externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: state.tenantId,
      externalType: 'User', ownerKind: 'app', ownerRefId: 'app-1', ownerClientId: 'client-1', status: 'active', revision: 1,
    }], nextCursor: null });
    if (target.pathname === `${OPEN_API_PATH}/link-sets/set-1/links`) {
      if (init.method === 'POST') {
        const pair = JSON.parse(init.body);
        if (state.links.some(item => item.localId === pair.localId || item.externalId === pair.externalId)) {
          return Response.json({ code: 'link_conflict' }, { status: 409 });
        }
        const link = { id: `link-${pair.localId}`, setId: 'set-1', ...pair, revision: 1 };
        state.links.push(link); state.writes += 1;
        return Response.json(link);
      }
      return Response.json({ items: state.links, nextCursor: null });
    }
    throw new Error(`unexpected_request:${target.pathname}`);
  };
  return state;
}

test('预览零写入；管理员确认后只建立唯一精确 Link 并可回读', async () => {
  const state = fixture();
  const planned = await preview({ rules: ['name'] });
  assert.equal(state.writes, 0);
  assert.deepEqual(planned.summary, { ready: 2, mapped: 0, review: 0, missing: 0 });
  const created = await confirm({ target: planned.context, localId: 'm1', externalId: 'p1', rules: ['name'] });
  assert.equal(created.localId, 'm1');
  assert.equal(created.externalId, 'p1');
  assert.equal(state.writes, 1);
  assert.deepEqual((await preview({ rules: ['name'] })).summary, { ready: 1, mapped: 1, review: 0, missing: 0 });
  delete globalThis.qiqiRuntimeTest;
});

test('手机号和邮箱从只读目录参与匹配，格式差异不阻断确认', async () => {
  const state = fixture();
  state.people[0].mobile = '13800000001';
  state.people[0].email = 'WANG@example.com';
  const planned = await preview({ rules: ['mobile', 'email'] });
  const candidate = planned.rows.find(row => row.localId === 'm1');
  assert.equal(candidate.status, 'ready');
  assert.equal(candidate.externalId, 'p1');
  const created = await confirm({ target: planned.context, localId: 'm1', externalId: 'p1',
    rules: ['mobile', 'email'] });
  assert.equal(created.localId, 'm1');
  assert.equal(created.externalId, 'p1');
  assert.equal(state.writes, 1);
  delete globalThis.qiqiRuntimeTest;
});

test('断连或成员目录权限不足时，预览失败且没有任何 Link 写入', async () => {
  const state = fixture();
  state.idpsOffline = true;
  await assert.rejects(preview({ rules: ['name'] }), /qiqi_transport_error/);
  assert.equal(state.writes, 0);
  state.idpsOffline = false;
  state.membersScopeAllowed = false;
  await assert.rejects(preview({ rules: ['name'] }), error => error.status === 403 && error.code === 'insufficient_scope');
  assert.equal(state.writes, 0);
  delete globalThis.qiqiRuntimeTest;
});

test('重名、过期姓名、换租户、非管理员与目标占用均不写入', async () => {
  const state = fixture();
  const target = (await preview({ rules: ['name'] })).context;
  state.people.push(person('p3', '王明'));
  assert.equal((await preview({ rules: ['name'] })).rows[0].status, 'review');
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), /mapping_rule_changed/);
  state.people.pop();
  state.people[0].statusId = 'UserStatus.resignation';
  assert.equal((await preview({ rules: ['name'] })).rows[0].status, 'missing');
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), /mapping_rule_changed/);
  state.people[0].statusId = 'UserStatus.incumbent';
  state.members[0].displayName = '改名';
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), /mapping_rule_changed/);
  state.members[0].displayName = '王明';
  state.tenantId = 'tenant-2';
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), /mapping_connection_changed/);
  state.tenantId = 'tenant-1';
  state.admin = false;
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), /forbidden/);
  state.admin = true;
  state.links.push({ id: 'other', setId: 'set-1', localId: 'other-member', externalId: 'p1', revision: 1 });
  await assert.rejects(confirm({ target, localId: 'm1', externalId: 'p1', rules: ['name'] }), error => error.status === 409);
  assert.equal(state.writes, 0);
  delete globalThis.qiqiRuntimeTest;
});
