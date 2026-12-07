import test from 'node:test';
import assert from 'node:assert/strict';
import { locateActionProject } from '../src/server/project-action-locator.ts';
const row = (id, code, name, customerId = 'c1') => ({ id, code, name, customerId });
test('编号优先完整名称；模糊唯一仍需确认，不读未确认项目资料', async () => {
  const rows = [row('p1', '一期', '项目甲'), row('p2', 'P2', '一期')];
  const read = async () => rows;
  assert.equal((await locateActionProject({ query: '一期' }, read)).projectId, 'p1');
  assert.equal((await locateActionProject({ query: '项目' }, read)).status, 'needs-selection');
  assert.equal((await locateActionProject({ query: '不存在' }, read)).status, 'not-found');
});
test('精确 ID 和名称查询都先加真实客户条件，错误归属立即拒绝', async () => {
  for (const input of [{ projectId: 'p1' }, { query: '项目甲' }]) {
    await assert.rejects(locateActionProject(input, async (_type, _fields, criteria, variables) => {
      assert.ok(criteria.includes('customerId = :customerId') && variables?.customerId === 'c1'); return [row('p1', 'P1', '项目甲', 'c2')];
    }, 'c1'), /project_action_customer_mismatch/);
  }
});
test('完整目录后部同名不能因首项精确而误选；候选有界', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => row(`p${i}`, `P${i}`, i === 0 || i === 100 ? '同名' : '其他'));
  const value = await locateActionProject({ query: '同名' }, async () => rows);
  assert.equal(value.status, 'needs-selection'); assert.equal(value.candidates.length, 2);
  const limited = await locateActionProject({ query: '其' }, async () => rows);
  assert.equal(limited.candidates.length, 5); assert.equal(limited.totalCandidates, 99); assert.equal(limited.hasMore, true);
});
test('非法输入和不完整/重复目录失败关闭；无目标不扫描 ERP', async () => {
  assert.equal((await locateActionProject({}, () => { throw Error('不应查询'); })).status, 'needs-selection');
  await assert.rejects(locateActionProject({ projectId: 'p1', query: '项目甲' }, async () => []), /project_action_target_invalid/);
  await assert.rejects(locateActionProject({ query: '甲' }, async () => [row('p1', 'P1', '甲'), row('p1', 'P1', '甲')]), /project_action_catalog_invalid/);
});
