import assert from 'node:assert/strict';
import test from 'node:test';
import { allDepartments, teamRuleRows, teamRuleSummary } from '../src/server/mappings/team-rule.ts';

const team = (id, name, status = 'active') => ({ id, name, parentId: null, status });
const department = (id, name, disabledTime = null) => ({ id, name, code: id, disabledTime, parent: null });
const link = (localId, externalId) => ({ id: `link-${localId}`, setId: 'set-1', localId, externalId,
  revision: 1, createdAt: '', updatedAt: '' });

test('仅双方启用、名称完全一致且各自唯一的部门可快捷建立', () => {
  const rows = teamRuleRows([
    team('t1', ' 研发部 '), team('t2', '销售部'), team('t3', '销售部'),
    team('t4', '交付部'), team('t5', '停用团队', 'suspended'), team('t6', '已映射'),
    team('t7', '目标占用'), team('t8', '名称包含'),
  ], [
    department('d1', '研发部'), department('d2', '销售部'), department('d3', '交付部'),
    department('d4', '交付部'), department('d5', '停用团队', '2026-01-01'),
    department('d6', '已映射'), department('d7', '目标占用'), department('d8', '名称包含部门'),
  ], [link('t6', 'd6'), link('another-team', 'd7')], 'set-1');

  assert.deepEqual(rows.map(row => row.status), [
    'ready', 'review', 'review', 'review', 'review', 'mapped', 'review', 'missing',
  ]);
  assert.equal(rows[0].externalId, 'd1');
  assert.equal(rows[0].reason, '名称一致 · 双方唯一');
  assert.equal(rows[6].reason, '企企部门已关联其他智客团队');
  assert.deepEqual(teamRuleSummary(rows), { ready: 1, mapped: 1, review: 5, missing: 1 });
});

test('重复 ID、错误集合或不完整企企分页不能生成可写预览', async () => {
  assert.throws(() => teamRuleRows([team('t1', 'A'), team('t1', 'B')], [], [], null), /mapping_identity_mismatch/);
  assert.throws(() => teamRuleRows([team('t1', 'A')], [department('d1', 'A'), department('d1', 'B')], [], null), /mapping_identity_mismatch/);
  assert.throws(() => teamRuleRows([team('t1', 'A')], [department('d1', 'A')], [link('t1', 'd1')], 'wrong'), /mapping_identity_mismatch/);
  assert.deepEqual((await allDepartments(async ({ offset }) => offset === 0
    ? { items: [department('d1', 'A')], total: 2, nextOffset: 1 }
    : { items: [department('d2', 'B')], total: 2, nextOffset: null })).map(item => item.id), ['d1', 'd2']);
  await assert.rejects(allDepartments(async () => ({ items: [department('d1', 'A')], total: 2, nextOffset: null })), /mapping_invalid_cursor/);
  await assert.rejects(allDepartments(async ({ offset }) => offset === 0
    ? { items: [department('d1', 'A')], total: 2, nextOffset: 1 }
    : { items: [department('d2', 'B')], total: 3, nextOffset: null }), /mapping_directory_changed/);
});
