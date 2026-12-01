import assert from 'node:assert/strict';
import test from 'node:test';
import { allLoginPeople, memberRuleRows, memberRuleSummary } from '../src/server/mappings/member-rule.ts';

const member = (id, displayName, status = 'active', mobile = null, primaryEmailAddress = null) =>
  ({ id, displayName, status, mobile, primaryEmailAddress });
const person = (id, name, disabledTime = null, statusId = 'UserStatus.incumbent', mobile = null, email = null) =>
  ({ id, name, code: id, statusId, isBizUser: true, mobile, email, disabledTime, department: null });
const link = (localId, externalId) => ({ id: `link-${localId}`, setId: 'set-1', localId, externalId,
  revision: 1, createdAt: '', updatedAt: '' });

test('仅双方在职且姓名完全一致、各自唯一、目标未占用的人员可快捷建立', () => {
  const rows = memberRuleRows([
    member('m1', ' 王明 '), member('m2', '张三'), member('m3', '张三'),
    member('m4', '李四'), member('m5', '赵六'), member('m6', '停用', 'suspended'),
    member('m7', '已绑'), member('m8', '被占'), member('m9', '特殊_名'), member('m10', '离职'),
  ], [
    person('p1', '王明'), person('p2', '张三'), person('p3', '李四'), person('p4', '李四'),
    person('p5', '赵六', '2026-01-01'), person('p6', '停用'), person('p7', '已绑'),
    person('p8', '被占'), person('p9', '特殊_名'), person('p10', '离职', null, 'UserStatus.resignation'),
  ], [link('m7', 'p7'), link('another-member', 'p8')], 'set-1');
  assert.deepEqual(rows.map(row => row.status), [
    'ready', 'review', 'review', 'review', 'missing', 'review', 'mapped', 'review', 'ready', 'missing',
  ]);
  assert.equal(rows[0].externalId, 'p1');
  assert.equal(rows[7].reason, '企企人员已关联其他智客成员');
  assert.deepEqual(memberRuleSummary(rows), { ready: 2, mapped: 1, review: 5, missing: 2 });
});

test('手机号和邮箱可独立匹配；多条规则指向不同人员时转人工核对', () => {
  const rows = memberRuleRows([
    member('m1', '本地甲', 'active', '+86 138-0000-0001', 'A@Example.com'),
    member('m2', '同名乙', 'active', '13900000002', 'conflict@example.com'),
  ], [
    person('p1', '外部甲', null, 'UserStatus.incumbent', '13800000001', 'a@example.com'),
    person('p2', '同名乙', null, 'UserStatus.incumbent', '13900000002', 'other@example.com'),
    person('p3', '另一个人', null, 'UserStatus.incumbent', '13700000003', 'conflict@example.com'),
  ], [], null, ['mobile', 'email']);
  assert.equal(rows[0].status, 'ready');
  assert.equal(rows[0].externalId, 'p1');
  assert.equal(rows[0].reason, '手机号、邮箱一致 · 双方唯一');
  assert.equal(rows[1].status, 'review');
  assert.equal(rows[1].reason, '不同规则匹配到不同企企人员');
});

test('重复 ID、错误集合或不完整 ERP 分页不能生成可写预览', async () => {
  assert.throws(() => memberRuleRows([member('m1', 'A'), member('m1', 'B')], [], [], null), /mapping_identity_mismatch/);
  assert.throws(() => memberRuleRows([member('m1', 'A')], [person('p1', 'A'), person('p1', 'B')], [], null), /mapping_identity_mismatch/);
  assert.throws(() => memberRuleRows([member('m1', 'A')], [person('p1', 'A')], [link('m1', 'p1')], 'wrong'), /mapping_identity_mismatch/);
  assert.deepEqual((await allLoginPeople(async ({ offset }) => offset === 0
    ? { items: [person('p1', 'A')], total: 2, nextOffset: 1 }
    : { items: [person('p2', 'B')], total: 2, nextOffset: null })).map(item => item.id), ['p1', 'p2']);
  await assert.rejects(allLoginPeople(async () => ({ items: [person('p1', 'A')], total: 2, nextOffset: null })), /mapping_invalid_cursor/);
  await assert.rejects(allLoginPeople(async ({ offset }) => offset === 0
    ? { items: [person('p1', 'A')], total: 2, nextOffset: 1 }
    : { items: [person('p2', 'B')], total: 3, nextOffset: null }), /mapping_directory_changed/);
  await assert.rejects(allLoginPeople(async () => { throw new Error('erp_offline'); }), /erp_offline/);
});

test('完整的 ERP 目录按固定分页并发读取，残页或计数变化一律拒绝', async () => {
  const people = Array.from({ length: 250 }, (_, index) => person(`p${index}`, `姓名${index}`));
  const offsets = [];
  const read = async ({ offset, limit }) => {
    offsets.push(offset);
    const items = people.slice(offset, offset + limit);
    return { items, total: people.length, nextOffset: offset + items.length < people.length ? offset + items.length : null };
  };
  assert.equal((await allLoginPeople(read)).length, 250);
  assert.deepEqual(offsets, [0, 100, 200]);
  await assert.rejects(allLoginPeople(async ({ offset, limit }) => {
    const items = people.slice(offset, offset + limit);
    return { items, total: offset === 200 ? 251 : 250,
      nextOffset: offset + items.length < 250 ? offset + items.length : null };
  }), /mapping_directory_changed/);
  await assert.rejects(allLoginPeople(async ({ offset, limit }) => {
    const items = people.slice(offset, offset + limit - (offset === 100 ? 1 : 0));
    return { items, total: 250, nextOffset: offset + items.length < 250 ? offset + items.length : null };
  }), /mapping_invalid_cursor/);
});
