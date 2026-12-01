import test from 'node:test';
import assert from 'node:assert/strict';
import { syncCustomerLink } from '../src/server/customer-links.ts';

function fixture() {
  const state = { customer: null, link: null, creates: 0 };
  const ports = {
    async createLinkSet(definition) {
      assert.equal(definition.externalTenantId, 'tenant1');
      assert.deepEqual(definition.localType, { kind: 'record', objectSlug: 'accounts' });
      return { id: 'set1' };
    },
    async lookupLink() {
      if (!state.link) throw { status: 404, code: 'not_found' };
      return state.link;
    },
    async findCustomer(id) { if (id) assert.equal(id, state.customer?.id); return state.customer; },
    async createCustomer() { state.creates++; return state.customer = { id: 'erp1' }; },
    async createLink(setId, pair) { return state.link = { id: 'link1', revision: 1, setId, ...pair }; },
  };
  return { state, ports, run: () => syncCustomerLink('record1', 'tenant1', ports) };
}

test('创建后回读保存 Link，重复调用不重复创建 ERP 客户', async () => {
  const f = fixture();
  const first = await f.run();
  assert.deepEqual(await f.run(), first);
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.link.externalId, 'erp1');
});
test('ERP 已写入而 Link 保存失败，下一次补齐同一个配对', async () => {
  const f = fixture();
  const save = f.ports.createLink;
  f.ports.createLink = async () => { throw new Error('connection_lost'); };
  await assert.rejects(f.run(), /connection_lost/);
  f.ports.createLink = save;
  await f.run();
  assert.equal(f.state.creates, 1);
  assert.equal(f.state.link.externalId, 'erp1');
});
test('集合写权限拒绝、查询失败都不得创建 ERP 数据', async () => {
  for (const operation of ['createLinkSet', 'lookupLink', 'findCustomer']) {
    const f = fixture();
    f.ports[operation] = async () => { throw new Error('access_or_transport_failure'); };
    await assert.rejects(f.run(), /access_or_transport_failure/);
    assert.equal(f.state.creates, 0);
    assert.equal(f.state.link, null);
  }
});
test('绑定外部对象不存在时不重新建客户、不换绑', async () => {
  const f = fixture();
  f.state.link = { setId: 'set1', localId: 'record1', externalId: 'gone' };
  f.ports.findCustomer = async () => null;
  await assert.rejects(f.run(), /linked_customer_unavailable/);
  assert.equal(f.state.creates, 0);
  assert.equal(f.state.link.externalId, 'gone');
});
test('ERP 回读失败不写 Link；配对冲突不能被吞掉', async () => {
  const f = fixture();
  f.ports.findCustomer = async () => null;
  await assert.rejects(f.run(), /qiqi_created_readback_failed/);
  assert.equal(f.state.link, null);
  f.ports.findCustomer = async () => f.state.customer;
  f.ports.createLink = async () => { throw new Error('link_conflict'); };
  await assert.rejects(f.run(), /link_conflict/);
  assert.equal(f.state.creates, 1);
});
