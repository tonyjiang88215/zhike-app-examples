import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePersonnel } from '../src/server/personnel.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
const set = { id: 'set1', ownerKind: 'app', ownerRefId: 'current-app', status: 'active',
  key: 'qiqi-personnel', localType: { kind: 'member' }, externalType: 'User', externalSystemKey: 'qiqi-erp',
  environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId: 'tenant1' };
const ports = { async listLinkSets(query) { assert.equal(query.owner, 'owned'); return { items: [set], nextCursor: null }; },
  async lookupLink(setId, { localId }) { return { id: 'link1', setId, localId, externalId: 'erp1', revision: 3 }; } };
test('同步能力读取同一 App 自有 Link 及其版本，无映射复制', async () => {
  assert.deepEqual(await resolvePersonnel('member1', 'tenant1', ports), { setId: 'set1', linkId: 'link1', revision: 3, localId: 'member1', externalId: 'erp1' });
});
test('未配置映射和非 App 所有者的同名集合失败', async () => {
  for (const items of [[], [{ ...set, ownerKind: 'api_client' }]]) await assert.rejects(resolvePersonnel('member1', 'tenant1', {
    ...ports, async listLinkSets() { return { items, nextCursor: null }; },
  }), /personnel_mapping_not_configured/);
});
test('租户、类型及状态错误拒绝，缺失绑定不回退', async () => {
  for (const change of [{ externalTenantId: 'other' }, { localType: { kind: 'team' } }, { status: 'suspended' }]) {
    await assert.rejects(resolvePersonnel('member1', 'tenant1', { ...ports, async listLinkSets() {
      return { items: [{ ...set, ...change }], nextCursor: null };
    } }), /mapping_scope_mismatch/);
  }
  await assert.rejects(resolvePersonnel('member1', 'tenant1', { ...ports, async lookupLink() { throw new Error('not_found'); } }), /personnel_mapping_missing/);
  await assert.rejects(resolvePersonnel('member1', 'tenant1', { ...ports, async lookupLink() {
    throw Object.assign(new Error('open_api_request_failed'), { status: 404 });
  } }), /personnel_mapping_missing/);
});
test('反向负责人按 ERP ID 精确查询同一个自有 Link', async () => {
 const result = await resolvePersonnel('erp1','tenant1',{...ports,async lookupLink(setId,query){
   assert.deepEqual(query,{externalId:'erp1'});
   return {id:'link1',revision:3,setId,localId:'member1',externalId:'erp1'};
 }},'external');
 assert.equal(result.localId,'member1');
});
