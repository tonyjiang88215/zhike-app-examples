import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const result = await build({ entryPoints: ['src/server/customer-operations/director-fields.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const service = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; delete globalThis.operatingTest; });
function fixture({ deny = false } = {}) {
 const config = { version: 1, customerGoal: 'cf_goal', successOwner: 'cf_owner', conditionsClues: 'cf_conditions', successClues: 'cf_standard' }, calls = [], writes = [];
 globalThis.operatingTest = { getSetting: async () => ({ value: config, revision: 4 }), requireWorkspaceAdmin: async () => { if (deny) throw new Error('admin_required'); }, setSetting: async (...args) => { writes.push(args); } };
 globalThis.fetch = async (url) => {
  const path = new URL(url).pathname; calls.push(path);
  if (path.endsWith('/objects/accounts')) return Response.json({ object: { objectSlug: 'accounts' }, fields: [{ fieldSlug: 'cf_goal', valueType: 'text', label: '客户目标', recordReadable: true }, { fieldSlug: 'cf_owner', valueType: 'entity', label: '成功负责人', recordReadable: true, relation: { cardinality: 'one', targetObjectSlug: 'users' } }] });
  if (path.endsWith('/objects/opportunities')) return Response.json({ object: { objectSlug: 'opportunities' }, fields: ['cf_conditions','cf_standard'].map(fieldSlug => ({ fieldSlug, valueType: 'text', recordReadable: true })) });
  if (path.endsWith('/members')) return Response.json({ items: [{ id: 'm1', displayName: '负责人同名', status: 'active' }, { id: 'm2', displayName: '负责人同名', status: 'active' }], nextCursor: null });
  throw new Error(path);
 };
 return { config, calls, writes };
}
test('CO-DIR-002 真实成员属性批量解析，空值覆盖旧笔记，同名成员仍保留独立身份', async () => {
 const f = fixture(); const fields = await service.nativeDirectorFields([{ recordId: 'a1', values: { cf_goal: '', cf_owner: 'm1' } }, { recordId: 'a2', values: { cf_goal: '持续提升质量', cf_owner: 'm2' } }]);
 assert.equal(fields.a1.values.business_goal, ''); assert.equal(fields.a1.values.success_owner, '负责人同名'); assert.notEqual(fields.a1.ownerId, fields.a2.ownerId); assert.equal(f.calls.filter(p => p.endsWith('/members')).length, 1); assert.equal(f.writes.length, 0);
});
test('CO-DIR-002 属性绑定仅管理员可写，使用CAS且不修改业务字段或授权', async () => {
 const f = fixture(); await service.saveDirectorFieldBinding({ config: f.config, expectedRevision: 4 }); assert.deepEqual(f.writes, [['customer-operations-director-fields', f.config, { expectedRevision: 4 }]]);
 fixture({ deny: true }); await assert.rejects(service.saveDirectorFieldBinding({ config: f.config, expectedRevision: 4 }), /admin_required/);
});
test('AI候选与人工字段分别映射，格式错误、重复字段、不可读字段拒绝', async () => {
 const f = fixture(); assert.throws(() => service.parseDirectorFields({ ...f.config, successClues: 'cf_conditions' }), /duplicate/); assert.throws(() => service.parseDirectorFields({ ...f.config, extra: 'scope' }), /invalid/);
 await assert.rejects(service.saveDirectorFieldBinding({ config: { ...f.config, customerGoal: 'not_allowed' }, expectedRevision: 4 }), /unreadable/);
 assert.deepEqual(service.directorClues({ cf_conditions: '仅AI候选', cf_standard: '' }, f.config), { conditions: '仅AI候选', success: null });
});
