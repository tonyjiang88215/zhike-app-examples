import assert from 'node:assert/strict';
import test from 'node:test';
import { mappingRows } from '../src/server/mappings/rows.ts';
const locals = [{ id: 'local1', label: '人员一' }, { id: 'local2', label: '人员二' }];
const link = { id: 'link1', setId: 'set1', localId: 'local1', externalId: 'erp1', revision: 2 };
test('完整目录按 ID 关联，未绑定行保留，名称不作为关联依据', () => {
  const rows = mappingRows(locals, 'set1', [link], new Map([['erp1', '改名后人员']]));
  assert.equal(rows[0].externalLabel, '改名后人员');
  assert.equal(rows[0].binding.revision, 2);
  assert.equal(rows[1].binding, null);
  assert.deepEqual(mappingRows(locals, null, [], new Map()).map(row => row.localId), ['local1', 'local2']);
});
test('ERP 失败、删除不丢弃 ID；解除只移除关联不移除本地行', () => {
  assert.equal(mappingRows(locals, 'set1', [link], null)[0].externalLabel, 'erp1（读取失败）');
  assert.equal(mappingRows(locals, 'set1', [link], new Map())[0].binding.externalId, 'erp1');
  assert.equal(mappingRows(locals, 'set1', [], new Map()).length, 2);
});
test('重复本地绑定或跨集合数据拒绝关联', () => {
  assert.throws(() => mappingRows(locals, 'set1', [link, link], new Map()), /mapping_identity_mismatch/);
  assert.throws(() => mappingRows(locals, 'other', [link], new Map()), /mapping_identity_mismatch/);
});
