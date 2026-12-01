import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const modules = {};
for (const [name, path] of Object.entries({ reviews: 'src/server/customer-operations/reviews.ts', content: 'src/shared/operating-review.ts', erp: 'src/server/customer-operations/erp-source.ts', projects: 'src/server/customer-operations/project-source.ts' })) {
  const result = await build({ entryPoints: [path], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  modules[name] = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
const { readOperatingReviews, saveOperatingReview } = modules.reviews;
const { reviewContent, parseReviewContent, validateReviewValues } = modules.content;
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; delete globalThis.operatingTest; });
const scope = { recordId: 'a1', cooperation: { kind: 'opportunity', recordId: 'o1' } };
const values = { decision: 'pause', conclusion: '总体暂缓新增投入；已签合作继续履约。\n取得验收签字及预算依据后复查。', goal: '客户确认目标尚未取得', support: '核对结算材料', next: '约定双方核验成果', due: '2026-10-20' };
const uuid = '12345678-1234-4567-8123-123456789abc';
function fixture({ accountDenied = false, wrongOpportunity = false, notesDenied = false, wrongNote = false, verifyFailure = false } = {}) {
  const calls = [], notes = new Map(), dedupe = new Map(); let failures = verifyFailure ? 1 : 0;
  const ptypes = modules.projects.PROJECT_FIELD_TYPES;
  const settings = { version: 1, sourceId: 'customer-source', fields: Object.fromEntries(Object.keys(modules.erp.ERP_FIELD_TYPES).map(key => [key, key])), customerCodes: { a1: 'A001' }, projects: { sourceId: 'project-source', fields: Object.fromEntries(Object.keys(ptypes).map(key => [key, key])) } };
  globalThis.operatingTest = { getSetting: async () => ({ value: settings }) };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null; calls.push({ path, method: init.method ?? 'GET', body, key: init.headers?.['idempotency-key'] });
    if (path.endsWith('/accounts/records/a1')) return accountDenied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户甲', values: {} });
    if (path.endsWith('/opportunities/records/o1')) return Response.json({ objectSlug: 'opportunities', recordId: 'o1', displayLabel: '后续合作', values: { account_id: wrongOpportunity ? 'a2' : 'a1' } });
    if (path.endsWith('/external-data/sources/project-source/records/query')) {
      assert.deepEqual(body.filters, [{ field: 'customerRecordId', operator: 'eq', value: 'a1' }, { field: 'customerCode', operator: 'eq', value: 'A001' }]);
      return Response.json({ sourceId: 'project-source', schemaHash: 'schema', dataRevision: 1, fields: Object.entries(ptypes).map(([fieldSlug, valueType]) => ({ fieldSlug, valueType })), items: [{ recordId: 'p1', revision: 1, values: { projectCode: 'XM001', projectName: '既有项目', customerCode: 'A001', customerRecordId: 'a1' } }], nextCursor: null });
    }
    if (path.endsWith('/notes') && init.method === 'POST') {
      if (notesDenied) return Response.json({ code: 'insufficient_scope' }, { status: 403 });
      const key = init.headers['idempotency-key']; assert.ok(key.startsWith('operating-review-'));
      let note = dedupe.get(key);
      if (!note) { note = { id: { noteId: `n${notes.size + 1}` }, ...body, createdAt: '2026-10-13T02:00:00Z' }; notes.set(note.id.noteId, note); dedupe.set(key, note); }
      return Response.json(note);
    }
    if (/\/notes\/n\d+$/.test(path)) {
      if (failures-- > 0) return Response.json({ code: 'read_unavailable' }, { status: 503 });
      return Response.json(notes.get(path.split('/').at(-1)));
    }
    if (path.endsWith('/notes/records/query')) {
      assert.equal(body.filter.$and[0].field, 'title'); assert.equal(body.filter.$and[0].operator, 'contains');
      const selected = [...notes.values()].filter(note => note.title.includes(body.filter.$and[0].value));
      return Response.json({ items: selected.map(note => ({ objectSlug: 'notes', recordId: note.id.noteId, values: { id: note.id.noteId, title: note.title, content: note.content, created_at: note.createdAt, related_records: wrongNote ? [{ objectSlug: 'accounts', recordId: 'a2' }] : note.relatedRecords } })), nextCursor: null });
    }
    throw new Error(path);
  };
  return { calls, notes };
}

test('管理笔记正文可读且准确往返，空结论/非法日期拒绝，不含隐藏 JSON', () => {
  const input = { ...values, conclusion: '保留反斜线 \\ 与\n## 客户总体安排\n这是输入文本，并非新字段。' };
  const content = reviewContent(input, { customer: '客户', cooperation: '合作', author: '经理' });
  assert.deepEqual(parseReviewContent(content), input);
  assert.equal(content.includes('<!--'), false); assert.equal(content.includes('"conclusion":'), false);
  assert.throws(() => validateReviewValues({ ...values, conclusion: '   ' }));
  assert.throws(() => validateReviewValues({ ...values, due: '2026-02-30' }));
  assert.equal(parseReviewContent(content.replace('## 管理支持', '## 未知字段')), null);
});
test('LC-003:保存→独立 GET→历史 Query，追加且幂等，不修改业务或自动创建任务', async () => {
  const f = fixture(), input = { ...scope, values, submissionId: uuid };
  const first = await saveOperatingReview(input), second = await saveOperatingReview(input);
  assert.equal(first.noteId, second.noteId); assert.equal(f.notes.size, 1);
  assert.deepEqual([...f.notes.values()][0].relatedRecords, [{ objectSlug: 'accounts', recordId: 'a1' }, { objectSlug: 'opportunities', recordId: 'o1' }]);
  const result = await readOperatingReviews(scope); assert.equal(result.items.length, 1); assert.equal(result.items[0].conclusion, values.conclusion); assert.equal(result.items[0].due, values.due);
  assert.ok(f.calls.some(call => /\/notes\/n1$/.test(call.path)));
  assert.equal(f.calls.some(call => ['PATCH', 'DELETE'].includes(call.method) || /tasks|notifications/.test(call.path)), false);
});
test('LC-003:客户失权、错合作、笔记失权或回读错归属不能呈现成功', async () => {
  for (const options of [{ accountDenied: true }, { wrongOpportunity: true }, { notesDenied: true }]) {
    const f = fixture(options); await assert.rejects(saveOperatingReview({ ...scope, values, submissionId: uuid })); assert.equal(f.notes.size, 0);
  }
  const f = fixture({ wrongNote: true }); await saveOperatingReview({ ...scope, values, submissionId: uuid }); await assert.rejects(readOperatingReviews(scope)); assert.equal(f.notes.size, 1);
});
test('LC-003:创建后的回读失败，重试相同意图不重复新增', async () => {
  const f = fixture({ verifyFailure: true }), input = { ...scope, values, submissionId: uuid };
  await assert.rejects(saveOperatingReview(input)); assert.equal(f.notes.size, 1);
  assert.equal((await saveOperatingReview(input)).noteId, 'n1'); assert.equal(f.notes.size, 1);
});
test('LC-003:ERP 项目通过来源与客户双核验，历史不串商机或其他项目', async () => {
  const f = fixture(), projectScope = { recordId: 'a1', cooperation: { kind: 'project', sourceId: 'project-source', recordId: 'p1' } };
  await saveOperatingReview({ ...projectScope, values, submissionId: uuid });
  assert.deepEqual([...f.notes.values()][0].relatedRecords, [{ objectSlug: 'accounts', recordId: 'a1' }]);
  assert.equal((await readOperatingReviews(projectScope)).items.length, 1);
  assert.equal((await readOperatingReviews(scope)).items.length, 0);
  await assert.rejects(saveOperatingReview({ ...projectScope, cooperation: { ...projectScope.cooperation, sourceId: 'other' }, values, submissionId: uuid }));
  await assert.rejects(saveOperatingReview({ ...projectScope, cooperation: { ...projectScope.cooperation, recordId: 'p2' }, values, submissionId: uuid }));
  assert.equal(f.notes.size, 1);
});
