import test from 'node:test';
import assert from 'node:assert/strict';
import { syncContactLink, syncContactMobile } from '../src/server/contact-links.ts';

function fixture() {
  const state = { contact: null, link: null, relations: [], creates: 0, adds: 0 };
  const ports = {
    async createLinkSet(definition) {
      assert.equal(definition.externalTenantId, 'tenant1');
      assert.equal(definition.externalType, 'PublicContact');
      assert.deepEqual(definition.localType, { kind: 'record', objectSlug: 'contacts' });
      return { id: 'set1' };
    },
    async lookupLink() { if (!state.link) throw { status: 404, code: 'not_found' }; return state.link; },
    async findPublicContact(id) { if (id) assert.equal(id, state.contact?.id); return state.contact; },
    async createPublicContact() { state.creates++; return state.contact = { id: 'person1' }; },
    async createLink(setId, pair) { return state.link = { id: 'link1', revision: 1, setId, ...pair }; },
    async findRelations(publicContactId, customerId) {
      return state.relations.filter(row => row.publicContactId === publicContactId && row.objectId === customerId);
    },
    async addRelation(publicContactId, customerId) {
      state.adds++;
      state.relations.push({ id: `relation${state.adds}`, publicContactId, objectType: 'Customer', objectId: customerId });
    },
  };
  return { state, ports, run: () => syncContactLink('local1', 'tenant1', async () => ['customer1', 'customer2', 'customer1'], ports) };
}

test('独立主档只建一次，所有客户分别关联，Link 绑定主档而不是关联 ID', async () => {
  const f = fixture();
  const first = await f.run();
  assert.deepEqual(await f.run(), first);
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.adds, 2);
  assert.equal(f.state.link.externalId, 'person1');
});
test('关联已写入但响应丢失，重试回读恢复，不重复创建', async () => {
  const f = fixture();
  const add = f.ports.addRelation;
  f.ports.addRelation = async (...args) => { await add(...args); throw new Error('response_lost'); };
  await assert.rejects(f.run(), /response_lost/);
  assert.equal(f.state.link.externalId, 'person1');
  f.ports.addRelation = add;
  await f.run();
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.adds, 2);
});
test('Link 保存失败后按外部引用恢复主档，冲突前不写关联', async () => {
  const f = fixture();
  const save = f.ports.createLink;
  f.ports.createLink = async () => { throw new Error('link_conflict'); };
  await assert.rejects(f.run(), /link_conflict/);
  assert.equal(f.state.adds, 0);
  f.ports.createLink = save;
  await f.run();
  assert.equal(f.state.creates, 1);
});
test('权限和读取故障不能当成没有记录', async () => {
  for (const op of ['createLinkSet', 'lookupLink', 'findPublicContact']) {
    const f = fixture();
    f.ports[op] = async () => { throw new Error('unavailable'); };
    await assert.rejects(f.run(), /unavailable/);
    assert.equal(f.state.creates, 0);
    assert.equal(f.state.adds, 0);
  }
});
test('主档删除不能重建；错误或重复关联不能继续添加', async () => {
  const f = fixture();
  await f.run();
  f.ports.findPublicContact = async () => null;
  await assert.rejects(f.run(), /linked_contact_unavailable/);
  assert.equal(f.state.creates, 1);
  f.ports.findPublicContact = async () => f.state.contact;
  f.ports.findRelations = async () => [{ id: 'bad', publicContactId: 'someoneElse', objectType: 'Customer', objectId: 'customer1' }];
  await assert.rejects(f.run(), /contact_relation_mismatch/);
  assert.equal(f.state.adds, 2);
});
test('手机号双向重复事件值相同则不写，写后必须回读成功', async () => {
  let target = '13800000001';
  let writes = 0;
  const ports = { readTarget: async () => target, writeTarget: async value => { writes++; target = value; } };
  assert.deepEqual(await syncContactMobile('13800000002', ports), { changed: true });
  assert.deepEqual(await syncContactMobile('13800000002', ports), { changed: false });
  assert.equal(writes, 1);
  ports.writeTarget = async () => {};
  await assert.rejects(syncContactMobile('13800000003', ports), /contact_mobile_readback_failed/);
});

test('没有客户也创建主档和 Link，后续关联复用原主档', async () => {
  const f = fixture();
  const first = await syncContactLink('local1', 'tenant1', async () => [], f.ports);
  assert.deepEqual(first.relationIds, []);
  assert.equal(f.state.link.externalId, 'person1');
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.adds, 0);
  await f.run();
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.adds, 2);
});
test('客户映射解析失败保留主档及 Link，修复后只补关系', async () => {
  const f = fixture();
  await assert.rejects(syncContactLink('local1', 'tenant1', async () => {
    throw new Error('customer_link_missing');
  }, f.ports), /customer_link_missing/);
  assert.equal(f.state.link.externalId, 'person1');
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.adds, 0);
  await f.run();
  assert.equal(f.state.creates, 1);
});
