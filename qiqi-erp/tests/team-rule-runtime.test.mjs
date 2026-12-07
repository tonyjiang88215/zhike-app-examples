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

const preview = await functionUnderTest('preview-team-rule-mappings');
const confirm = await functionUnderTest('confirm-team-rule-mapping');
const envelope = list => v1Ok(gqlListResult(list));
const department = (id, name, disabledTime = null) => ({ id, name, code: id, disabledTime, parent: null });

function fixture() {
  const state = {
    teams: [
      { id: 't1', name: '研发部', parentId: null, status: 'active' },
      { id: 't2', name: '销售部', parentId: null, status: 'active' },
    ],
    departments: [department('d1', '研发部'), department('d2', '销售部')],
    links: [], writes: 0, tenantId: 'tenant-1', admin: true, teamsScopeAllowed: true, idpsOffline: false,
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
      if (query.objectType !== 'Department') throw new Error('unexpected_erp_object');
      let rows = state.departments;
      const idOrName = query.variables.id ?? query.variables.value;
      if (query.criteriaStr?.includes('id = :id') && typeof idOrName === 'string') {
        rows = rows.filter(item => item.id === idOrName);
      } else if (query.criteriaStr?.includes('name = :value') && typeof idOrName === 'string') {
        rows = rows.filter(item => item.name === idOrName);
      }
      return envelope(rows.slice(query.firstResult, query.firstResult + query.maxResult));
    }
    if (target.origin !== ZHIKE_API_ORIGIN) throw new Error(`unexpected_origin:${target.origin}`);
    if (target.pathname === `${OPEN_API_PATH}/teams`) {
      if (!state.teamsScopeAllowed) return Response.json({ code: 'insufficient_scope' }, { status: 403 });
      const name = target.searchParams.get('name');
      const status = target.searchParams.get('status');
      return Response.json({ items: state.teams.filter(item => (!status || item.status === status)
        && (!name || item.name.includes(name))), nextCursor: null });
    }
    if (target.pathname.startsWith(`${OPEN_API_PATH}/teams/`)) {
      const id = target.pathname.split('/').at(-1);
      const team = state.teams.find(item => item.id === id);
      return team ? Response.json(team) : Response.json({ code: 'not_found' }, { status: 404 });
    }
    if (target.pathname === `${OPEN_API_PATH}/link-sets`) return Response.json({ items: [{
      id: 'set-team', key: 'qiqi-departments', name: '企企部门映射', localType: { kind: 'team' },
      externalSystemKey: 'qiqi-erp', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: state.tenantId,
      externalType: 'Department', ownerKind: 'app', ownerRefId: 'app-1', ownerClientId: 'client-1', status: 'active', revision: 1,
    }], nextCursor: null });
    if (target.pathname === `${OPEN_API_PATH}/link-sets/set-team/links`) {
      if (init.method === 'POST') {
        const pair = JSON.parse(init.body);
        if (state.links.some(item => item.localId === pair.localId || item.externalId === pair.externalId)) {
          return Response.json({ code: 'link_conflict' }, { status: 409 });
        }
        const link = { id: `link-${pair.localId}`, setId: 'set-team', ...pair, revision: 1 };
        state.links.push(link); state.writes += 1;
        return Response.json(link);
      }
      return Response.json({ items: state.links, nextCursor: null });
    }
    throw new Error(`unexpected_request:${target.pathname}`);
  };
  return state;
}

test('部门预览零写入；管理员确认后只建立唯一同名 Link 并可回读', async () => {
  const state = fixture();
  const planned = await preview();
  assert.equal(state.writes, 0);
  assert.deepEqual(planned.summary, { ready: 2, mapped: 0, review: 0, missing: 0 });
  const created = await confirm({ target: planned.context, localId: 't1', externalId: 'd1' });
  assert.equal(created.localId, 't1');
  assert.equal(created.externalId, 'd1');
  assert.equal(state.writes, 1);
  assert.deepEqual((await preview()).summary, { ready: 1, mapped: 1, review: 0, missing: 0 });
  delete globalThis.qiqiRuntimeTest;
});

test('重名、停用、改名、换租户、非管理员与目标占用均不写入', async () => {
  const state = fixture();
  const target = (await preview()).context;
  state.departments.push(department('d3', '研发部'));
  assert.equal((await preview()).rows[0].status, 'review');
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), /mapping_rule_changed/);
  state.departments.pop();
  state.departments[0].disabledTime = '2026-01-01';
  assert.equal((await preview()).rows[0].status, 'missing');
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), /mapping_rule_changed/);
  state.departments[0].disabledTime = null;
  state.teams[0].name = '新研发部';
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), /mapping_rule_changed/);
  state.teams[0].name = '研发部';
  state.tenantId = 'tenant-2';
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), /mapping_connection_changed/);
  state.tenantId = 'tenant-1';
  state.admin = false;
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), /forbidden/);
  state.admin = true;
  state.links.push({ id: 'other', setId: 'set-team', localId: 'other-team', externalId: 'd1', revision: 1 });
  await assert.rejects(confirm({ target, localId: 't1', externalId: 'd1' }), error => error.status === 409);
  assert.equal(state.writes, 0);
  delete globalThis.qiqiRuntimeTest;
});

test('断连或团队目录权限不足时预览失败且零写入', async () => {
  const state = fixture();
  state.idpsOffline = true;
  await assert.rejects(preview(), /qiqi_transport_error/);
  assert.equal(state.writes, 0);
  state.idpsOffline = false;
  state.teamsScopeAllowed = false;
  await assert.rejects(preview(), error => error.status === 403 && error.code === 'insufficient_scope');
  assert.equal(state.writes, 0);
  delete globalThis.qiqiRuntimeTest;
});
