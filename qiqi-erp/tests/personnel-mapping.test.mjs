import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonnelService } from '../src/server/personnel/service.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';

const target = { environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'ERP-T1' };
const set = { id: 'SET-1', key: 'qiqi-personnel', name: '企企人员映射', localType: { kind: 'member' },
  externalSystemKey: 'qiqi-erp', externalType: 'User', ...target,
  ownerKind: 'app', ownerRefId: 'APP-1', ownerClientId: 'CLIENT-1', status: 'active', revision: 1 };
const link = { id: 'LINK-1', setId: set.id, localId: 'MEMBER-1', externalId: 'ERP-U1', revision: 2 };
const member = { id: link.localId, displayName: '测试成员', status: 'active' };
const person = { id: link.externalId, name: '测试人员', statusId: 'UserStatus.incumbent' };
const missing = () => Object.assign(new Error('resource_not_found'), { status: 404, code: 'resource_not_found' });

function fixture({ owned = [set], setValue = set, personValue = person, overrides = {}, offline = false, kind = 'member' } = {}) {
  const calls = [];
  const methods = {
    listLinkSets: async () => ({ items: owned, nextCursor: null }),
    getLinkSet: async () => setValue,
    createLinkSet: async definition => ({ ...set, ...definition }),
    createLink: async (setId, pair) => ({ ...link, setId, ...pair }),
    listLinks: async () => ({ items: [link], nextCursor: null }),
    getLink: async () => link,
    updateLink: async (setId, linkId, pair) => ({ ...link, setId, id: linkId, ...pair, revision: 3 }),
    deleteLink: async () => undefined,
    lookupLink: async () => link,
    getMember: async () => member,
    ...overrides,
  };
  const platform = Object.fromEntries(Object.entries(methods).map(([key, fn]) => [key, async (...args) => {
    calls.push([key, ...args]); return fn(...args);
  }]));
  const directory = {
    getContext: async () => { calls.push(['getContext']); if (offline) throw new Error('qiqi_http_error');
      return { ...target, externalTenantName: '测试租户' }; },
    getPerson: async id => { calls.push(['getPerson', id]); if (offline) throw new Error('qiqi_http_error'); return personValue; },
  };
  const service = createPersonnelService({ platform, directory, environmentKey: target.environmentKey, kind });
  return { service, calls };
}

test('部门集合独立使用 team/Department，不能混用人员集合', async () => {
  const f = fixture({ kind: 'team', owned: [] });
  await f.service.createBinding({ target, localId: member.id, externalId: person.id });
  const created = f.calls.find(([name]) => name === 'createLinkSet')[1];
  assert.equal(created.key, 'qiqi-departments');
  assert.deepEqual(created.localType, { kind: 'team' });
  assert.equal(created.externalType, 'Department');
  await assert.rejects(fixture({ kind: 'team' }).service.discover(), /mapping_set_scope_mismatch/);
});

test('发现集合只读取，查询限定所有者、成员、环境与 ERP 租户', async () => {
  const f = fixture({ owned: [] });
  assert.equal(await f.service.discover(), null);
  const query = f.calls.find(c => c[0] === 'listLinkSets')[1];
  assert.deepEqual(query, { owner: 'owned', key: 'qiqi-personnel', localType: 'member',
    externalSystemKey: 'qiqi-erp', externalType: 'User', ...target, limit: 2 });
  assert.equal(f.calls.filter(c => c[0].startsWith('create')).length, 0);
});

test('首次显式保存先检验两端，然后创建平台集合和 Link', async () => {
  const f = fixture({ owned: [] });
  const result = await f.service.createBinding({ target, localId: member.id, externalId: person.id });
  assert.equal(result.id, link.id);
  const create = f.calls.find(c => c[0] === 'createLinkSet')[1];
  assert.deepEqual(create, { key: 'qiqi-personnel', name: '企企人员映射', localType: { kind: 'member' },
    externalSystemKey: 'qiqi-erp', externalType: 'User', ...target });
  assert.ok(f.calls.findIndex(c => c[0] === 'getPerson') < f.calls.findIndex(c => c[0] === 'createLinkSet'));
  assert.deepEqual(f.calls.find(c => c[0] === 'createLink'), ['createLink', set.id, { localId: member.id, externalId: person.id }]);
});

test('已有集合直接复用，相同 pair 的幂等由平台处理', async () => {
  const f = fixture();
  await f.service.createBinding({ target, localId: member.id, externalId: person.id });
  await f.service.createBinding({ target, localId: member.id, externalId: person.id });
  assert.equal(f.calls.filter(c => c[0] === 'createLinkSet').length, 0);
  assert.equal(f.calls.filter(c => c[0] === 'createLink').length, 2);
});

test('读取后 Connection 换租户，保存拒绝而不是静默写新范围', async () => {
  const f = fixture();
  await assert.rejects(f.service.createBinding({ target: { ...target, externalTenantId: 'old-tenant' }, localId: member.id, externalId: person.id }),
    { message: 'mapping_connection_changed' });
  assert.equal(f.calls.filter(c => c[0].startsWith('create')).length, 0);
});

test('错误的成员、外部类型、环境、租户、所有者和状态均不复用', async () => {
  for (const wrong of [{ localType: { kind: 'team' } }, { externalType: 'Customer' },
    { environmentKey: 'other-environment' }, { externalTenantId: 'OTHER' }, { ownerKind: 'api_client' }, { status: 'suspended' }]) {
    const f = fixture({ owned: [{ ...set, ...wrong }] });
    await assert.rejects(f.service.discover(), { message: 'mapping_set_scope_mismatch' });
  }
  const f = fixture({ owned: [set, { ...set, id: 'duplicate' }] });
  await assert.rejects(f.service.discover(), { message: 'mapping_set_ambiguous' });
});

test('不存在的成员/ERP 人员不创建集合，API 权限失败不伪装成不存在', async () => {
  const f = fixture({ owned: [], overrides: { getMember: async () => { throw missing(); } } });
  await assert.rejects(f.service.createBinding({ target, localId: member.id, externalId: person.id }), { message: 'mapping_member_not_found' });
  assert.equal(f.calls.filter(c => c[0].startsWith('create')).length, 0);
  const g = fixture({ owned: [], personValue: null });
  await assert.rejects(g.service.createBinding({ target, localId: member.id, externalId: person.id }), { message: 'mapping_person_not_found' });
  assert.equal(g.calls.filter(c => c[0].startsWith('create')).length, 0);
  const denied = Object.assign(new Error('insufficient_scope'), { status: 403 });
  const h = fixture({ overrides: { getMember: async () => { throw denied; } } });
  await assert.rejects(h.service.readMember(member.id), error => error === denied);
});

test('已有绑定详情不因 ERP 离线消失；已删除成员允许显示 null', async () => {
  const f = fixture({ offline: true, overrides: { getMember: async () => { throw missing(); } } });
  assert.deepEqual(await f.service.getBinding({ setId: set.id, linkId: link.id }), link);
  assert.equal(await f.service.readMember(member.id), null);
  assert.equal(f.calls.some(c => ['getContext', 'getPerson'].includes(c[0])), false);
});

test('列表使用平台 cursor，不拉取全量，也不查询 ERP', async () => {
  const f = fixture({ offline: true });
  assert.equal((await f.service.listBindings({ setId: set.id, cursor: 'CURSOR', limit: 10 })).items[0].id, link.id);
  assert.deepEqual(f.calls.find(c => c[0] === 'listLinks'), ['listLinks', set.id, { cursor: 'CURSOR', limit: 10 }]);
  assert.equal(f.calls.some(c => c[0] === 'getContext'), false);
});

test('共享但非拥有的集合不被此 App 当维护集合', async () => {
  const f = fixture({ owned: [] });
  await assert.rejects(f.service.removeBinding({ setId: set.id, linkId: link.id, expectedRevision: 2 }), { message: 'mapping_set_not_owned' });
  assert.equal(f.calls.some(c => c[0] === 'deleteLink'), false);
});

test('修改带原 revision，412 和 409 原样抛出，不读新版本覆盖或重试', async () => {
  for (const status of [412, 409]) {
    const conflict = Object.assign(new Error('conflict'), { status });
    const f = fixture({ overrides: { updateLink: async () => { throw conflict; } } });
    await assert.rejects(f.service.updateBinding({ setId: set.id, linkId: link.id, localId: member.id, externalId: person.id, expectedRevision: 2 }),
      error => error === conflict);
    const updates = f.calls.filter(c => c[0] === 'updateLink');
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].at(-1), { expectedRevision: 2 });
  }
});

test('旧租户集合不能用于新 Connection 的修改', async () => {
  const old = { ...set, externalTenantId: 'OLD' };
  const f = fixture({ owned: [old], setValue: old });
  await assert.rejects(f.service.updateBinding({ setId: set.id, linkId: link.id, localId: member.id, externalId: person.id, expectedRevision: 2 }),
    { message: 'mapping_connection_changed' });
  assert.equal(f.calls.some(c => c[0] === 'updateLink'), false);
});

test('ERP 离线仍可有条件解除；不触发两端人员写入', async () => {
  const f = fixture({ offline: true });
  await f.service.removeBinding({ setId: set.id, linkId: link.id, expectedRevision: 2 });
  assert.deepEqual(f.calls.find(c => c[0] === 'deleteLink'), ['deleteLink', set.id, link.id, { expectedRevision: 2 }]);
  assert.deepEqual(f.calls.map(c => c[0]), ['getLinkSet', 'listLinkSets', 'deleteLink']);
});

test('旧 revision 解除失败不重试，不可省略 revision', async () => {
  const stale = Object.assign(new Error('revision_conflict'), { status: 412 });
  const f = fixture({ overrides: { deleteLink: async () => { throw stale; } } });
  await assert.rejects(f.service.removeBinding({ setId: set.id, linkId: link.id, expectedRevision: 2 }), error => error === stale);
  assert.equal(f.calls.filter(c => c[0] === 'deleteLink').length, 1);
  for (const expectedRevision of [undefined, 0, -1, 1.5, '2']) {
    await assert.rejects(f.service.removeBinding({ setId: set.id, linkId: link.id, expectedRevision }), { message: 'mapping_invalid_revision' });
  }
});

test('正反解析使用同一 Link，不查 ERP，不回退授权用户', async () => {
  const f = fixture({ offline: true });
  assert.equal(await f.service.resolveExternal({ setId: set.id, localId: member.id }), person.id);
  assert.equal(await f.service.resolveLocal({ setId: set.id, externalId: person.id }), member.id);
  assert.deepEqual(f.calls.filter(c => c[0] === 'lookupLink'), [
    ['lookupLink', set.id, { localId: member.id }], ['lookupLink', set.id, { externalId: person.id }],
  ]);
  const g = fixture({ overrides: { lookupLink: async () => { throw missing(); } } });
  await assert.rejects(g.service.resolveExternal({ setId: set.id, localId: member.id }), { message: 'mapping_binding_not_found' });
});

test('额外字段、空 ID、异常分页在平台调用前拒绝', async () => {
  const f = fixture();
  for (const input of [null, { setId: '' }, { setId: set.id, limit: 101 }, { setId: set.id, token: 'not-accepted' }]) {
    await assert.rejects(f.service.listBindings(input), error => error.message.startsWith('mapping_invalid_'));
  }
  assert.equal(f.calls.length, 0);
});

test('调用方已解析上下文时 discover 不再重复读 userinfo', async () => {
  // 页面加载本来会读两次同一个 userinfo（readMappings 一次、discover 一次），
  // 每次都是一轮 HTTPS 往返，且卡在整条链路最前面。
  const f = fixture({ owned: [set] });
  assert.equal((await f.service.discover(target)).id, set.id);
  assert.equal(f.calls.some(c => c[0] === 'getContext'), false);
  assert.deepEqual(f.calls.find(c => c[0] === 'listLinkSets')[1], { owner: 'owned', key: 'qiqi-personnel',
    localType: 'member', externalSystemKey: 'qiqi-erp', externalType: 'User', ...target, limit: 2 });
});

test('不传上下文时 discover 仍自行读取，行为与原来一致', async () => {
  const f = fixture({ owned: [set] });
  assert.equal((await f.service.discover()).id, set.id);
  assert.equal(f.calls.filter(c => c[0] === 'getContext').length, 1);
});
