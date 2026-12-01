import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const loaded = {};
for (const [key, path] of Object.entries({ domain: 'src/shared/director-records.ts', service: 'src/server/customer-operations/director-records.ts', model: 'src/app/pages/customer-operations/director-model.ts' })) {
  const result = await build({ entryPoints: [path], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
  loaded[key] = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
const { directorBasis, valueState, evidenceDelta, validateDirectorData, directorContent, parseDirectorContent } = loaded.domain;
const { readDirectorRecords, saveDirectorRecord } = loaded.service;
const scope = { recordId: 'a1', cooperation: { kind: 'opportunity', recordId: 'o1' } };
const uuid = '12345678-1234-4567-8123-123456789abc';
const evidence = (text = 'A', extra = {}) => ({ kind: 'evidence', dimension: 'standard', text, status: 'confirmed', who: '客户实际参与人', date: '2026-10-13', period: '一期范围', evidence: '实际会议纪要引用', ...extra });
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; delete globalThis.operatingTest; });
function fixture({ wrongOpportunity = false, denied = false, verifyFailure = false } = {}) {
  const notes = new Map(), dedupe = new Map(), calls = []; let failure = verifyFailure ? 1 : 0;
  globalThis.operatingTest = { getSetting: async () => ({ value: null }) };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method ?? 'GET' });
    if (/accounts\/records\/a1$/.test(path)) return denied ? Response.json({ code: 'insufficient_scope' }, { status: 403 }) : Response.json({ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户甲', values: {} });
    if (/accounts\/records$/.test(path)) return Response.json({ items: [{ objectSlug: 'accounts', recordId: 'a1', displayLabel: '客户甲', values: {} }], nextCursor: null });
    if (/opportunities\/records\/o1$/.test(path)) return Response.json({ objectSlug: 'opportunities', recordId: 'o1', displayLabel: '合作甲', values: { account_id: wrongOpportunity ? 'a2' : 'a1' } });
    if (path.endsWith('/notes') && init.method === 'POST') {
      const key = init.headers['idempotency-key']; let note = dedupe.get(key);
      if (note && note.content !== body.content) return Response.json({ code: 'idempotency_conflict' }, { status: 409 });
      if (!note) { note = { id: { noteId: `n${notes.size + 1}` }, ...body, createdAt: `2026-10-14T02:00:${String(notes.size).padStart(2, '0')}Z` }; notes.set(note.id.noteId, note); dedupe.set(key, note); }
      return Response.json(note);
    }
    if (/\/notes\/n\d+$/.test(path)) { if (failure-- > 0) return Response.json({ code: 'read_unavailable' }, { status: 503 }); return Response.json(notes.get(path.split('/').at(-1))); }
    if (path.endsWith('/notes/records/query')) {
      const rows = [...notes.values()].filter(n => body.filter.$and.every(f => n.title.includes(f.value))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return Response.json({ items: rows.map(n => ({ objectSlug: 'notes', recordId: n.id.noteId, values: { id: n.id.noteId, title: n.title, content: n.content, created_at: n.createdAt, related_records: n.relatedRecords } })), nextCursor: null });
    }
    throw new Error(path);
  };
  return { notes, calls };
}
test('CO-DIR-001 标准A、草稿B、再次确认A不丢B；确认B后草稿解决，标准不推导成果', () => {
  const a = evidence(), b = evidence('B', { status: 'draft', who: '', date: null, period: '', evidence: '' });
  const records = [evidence(), b, a];
  assert.equal(valueState(records).proposal.text, 'B'); assert.equal(valueState(records).result, undefined);
  assert.equal(valueState([evidence('B'), ...records]).proposal, undefined);
});
test('确认缺人、时期、依据、未来日期及未知字段拒绝；观察不能冒充标准确认', () => {
  for (const extra of [{ who: '' }, { period: '' }, { evidence: '' }, { date: '2099-01-01' }, { admin: true }, { status: 'observed' }]) assert.throws(() => validateDirectorData(evidence('A', extra)));
});
test('管理笔记可读、正文与回查结构一致，原生破坏格式不会伪造确认', () => {
  const value = { version: 2, scope, submissionId: uuid, author: '经理', data: evidence('包含\\与\n## 标题') };
  const text = directorContent(value); assert.deepEqual(parseDirectorContent(text), value);
  assert.ok(text.includes('实际会议纪要引用')); assert.equal(parseDirectorContent(text.replace('客户实际参与人', '另一人')), null);
});
test('CO-DIR-001/002 SF创建→独立GET→Query→重建；无任务/通知/ERP写入', async () => {
  const f = fixture();
  const saved = await saveDirectorRecord({ scope, data: evidence(), submissionId: uuid });
  assert.equal(saved.id, 'n1'); assert.equal((await readDirectorRecords({ recordId: 'a1' })).items[0].data.text, 'A');
  assert.equal((await saveDirectorRecord({ scope, data: evidence(), submissionId: uuid })).id, 'n1'); assert.equal(f.notes.size, 1);
  assert.ok(f.calls.some(c => c.path.endsWith('/notes/n1'))); assert.equal(f.calls.some(c => c.method === 'PATCH' || /tasks|notifications|erp/.test(c.path)), false);
});
test('CO-DIR-002 创建回读失败保留同意图，重试不重复；客户失权、错商机零写入', async () => {
  const f = fixture({ verifyFailure: true }); await assert.rejects(saveDirectorRecord({ scope, data: evidence(), submissionId: uuid })); assert.equal(f.notes.size, 1);
  assert.equal((await saveDirectorRecord({ scope, data: evidence(), submissionId: uuid })).id, 'n1');
  for (const options of [{ wrongOpportunity: true }, { denied: true }]) { const f = fixture(options); await assert.rejects(saveDirectorRecord({ scope, data: evidence(), submissionId: uuid })); assert.equal(f.notes.size, 0); }
});
test('CO-DIR-001 同文本新材料/确认人属于新依据；旧安排保留快照，清空也是前提变化', async () => {
  fixture(); const first = await saveDirectorRecord({ scope, data: evidence(), submissionId: uuid });
  const basis = await directorBasis([first], scope);
  const second = await saveDirectorRecord({ scope, data: evidence('A', { who: '第二确认人', evidence: '第二份材料' }), submissionId: '12345678-1234-4567-8123-123456789abd' });
  assert.equal((await evidenceDelta(basis, [second, first])).length, 1);
  const after = await directorBasis([second, first], scope); assert.notDeepEqual(after, basis);
});
test('CO-DIR-002 收到材料不等于归属核验，核验必须勾选且有实际目标', () => {
  const base = { kind: 'attribution', subject: '反馈归属', owner: '实际协调人', needs: '项目引用及范围', next: '核对材料', due: '2026-10-20', reference: '原引用', evidence: '实际材料', status: 'materials', target: null, verified: false };
  assert.equal(validateDirectorData(base).status, 'materials');
  assert.throws(() => validateDirectorData({ ...base, status: 'verified', target: scope.cooperation }));
  assert.throws(() => validateDirectorData({ ...base, status: 'verified', verified: true }));
});

test('CO-DIR-002 新依据变化阻断旧basis安排；错误原生关联不作为客户确认', async () => {
 const f = fixture(), oldBasis = await directorBasis([], scope);
 await saveDirectorRecord({ scope, data: evidence(), submissionId: uuid });
 await assert.rejects(saveDirectorRecord({ scope, submissionId: '12345678-1234-4567-8123-123456789abe', data: { kind: 'arrangement', decision: 'discuss', conclusion: '核对后再决定', support: '', next: '核对依据', due: null, exceptions: '', basis: oldBasis } }), /director_basis_changed/);
 assert.equal(f.notes.size, 1); f.notes.get('n1').relatedRecords = [{ objectSlug: 'accounts', recordId: 'a2' }];
 await assert.rejects(readDirectorRecords({ recordId: 'a1' }), /scope_mismatch/);
});
test('同文字但不同范围的确认不会解决另一范围的待讨论草稿', () => {
 const draft = evidence('A', { status: 'draft', who: '', date: null, period: '二期范围', evidence: '' });
 assert.equal(valueState([evidence('A'), draft]).proposal.period, '二期范围');
});

test('客户总体方向按同客户最新记录呈现，单项合作结论仍独立且不串客户', () => {
 const arrangement = (id, cooperation, decision) => ({ id, scope: { recordId: 'a1', cooperation: { kind: 'opportunity', recordId: cooperation } }, data: { kind: 'arrangement', decision, conclusion: id } });
 const a = arrangement('A结论', 'o1', 'discuss'), b = arrangement('B结论', 'o2', 'discuss'), other = { ...b, id: '其他客户', scope: { ...b.scope, recordId: 'a2' } };
 const entries = [other, b, a]; assert.equal(loaded.model.latestCustomerArrangement(entries, 'a1').id, b.id); assert.equal(loaded.model.latestArrangement(entries, scope).id, a.id); assert.equal(loaded.model.latestCustomerArrangement(entries, 'a3'), undefined);
});

test('客户层人工归属核验仅联看精确目标，不把材料状态或同名引用升级为合作依据', () => {
 const attribution = (id, target, extra = {}) => ({ id, scope: { recordId: 'a1', cooperation: null }, data: { kind: 'attribution', status: 'verified', verified: true, target }, ...extra });
 const exact = attribution('实际核验', scope.cooperation), entries = [exact, attribution('另一合作', { kind: 'opportunity', recordId: 'o2' }), attribution('项目同ID', { kind: 'project', recordId: 'o1' }), attribution('另一客户', scope.cooperation, { scope: { recordId: 'a2', cooperation: null } }), attribution('仅收到材料', null, { data: { kind: 'attribution', status: 'materials', verified: false, target: null } })];
 assert.deepEqual(loaded.model.verifiedAttributions(entries, scope), [exact]);
 assert.deepEqual(loaded.model.verifiedAttributions(entries, { ...scope, cooperation: null }), []);
 assert.equal(entries[0].scope.cooperation, null);
});

test('客户层归属按来源和原始身份区分ERP项目，同项目ID也不能串来源', () => {
 const target = { kind: 'project', recordId: 'p1', sourceId: 'sourceA', originKey: 'originA' };
 const entry = (id, cooperation) => ({ id, scope: { recordId: 'a1', cooperation: null }, data: { kind: 'attribution', status: 'verified', verified: true, target: cooperation } });
 const exact = entry('本项核验', target), entries = [exact, entry('另一来源', { ...target, sourceId: 'sourceB' }), entry('另一原始身份', { ...target, originKey: 'originB' }), entry('缺少原始身份', { kind: 'project', recordId: 'p1', sourceId: 'sourceA' })];
 assert.deepEqual(loaded.model.verifiedAttributions(entries, { recordId: 'a1', cooperation: target }), [exact]);
});

test('CO-DIR-003 大依据快照按Host消息预算分段，游标重读核验且不越客户范围', async () => {
 const f = fixture(), basis = { premises: Object.fromEntries(['business_goal','success_owner','relationship','conditions','authority','support','obstacle','responsibility','support_timing'].map(k => [k, '核'.repeat(4000)])), evidence: [] };
 for (let i = 1; i <= 4; i++) {
  const submissionId = `12345678-1234-4567-8123-123456789ab${i}`;
  const content = directorContent({ version: 2, scope, submissionId, author: '实际经理', data: { kind: 'arrangement', decision: 'discuss', conclusion: '核对后再决定支持', support: '', next: '核对客户材料', due: null, exceptions: '', basis } });
  f.notes.set('n' + i, { id: { noteId: 'n' + i }, title: `【经营管理-v2:a1】管理安排 · 合作甲 · ${submissionId}`, content, relatedRecords: [{ objectSlug: 'accounts', recordId: 'a1' }, { objectSlug: 'opportunities', recordId: 'o1' }], createdAt: `2026-10-14T02:00:0${i}Z` });
 }
 const first = await readDirectorRecords({ recordId: 'a1' }); assert.ok(first.nextCursor?.startsWith('DR1:')); assert.ok(Buffer.byteLength(JSON.stringify(first)) < 256 * 1024);
 const second = await readDirectorRecords({ recordId: 'a1', cursor: first.nextCursor }); assert.ok(Buffer.byteLength(JSON.stringify(second)) < 256 * 1024); assert.equal(new Set([...first.items, ...second.items].map(e => e.id)).size, 2);
 await assert.rejects(readDirectorRecords({ recordId: 'a2', cursor: first.nextCursor }));
 f.notes.get('n4').title += ' changed'; await assert.rejects(readDirectorRecords({ recordId: 'a1', cursor: first.nextCursor }), /page_changed/);
});


test('CO-DIR-003 续页重新核验客户和笔记，原生属性配置只在首屏读取', async () => {
  const f = fixture(); let settings = 0;
  globalThis.operatingTest.getSetting = async () => { settings++; return { value: null }; };
  await readDirectorRecords({ recordId: 'a1' }); assert.equal(settings, 1);
  await readDirectorRecords({ recordId: 'a1', cursor: 'public-next-page' });
  assert.equal(settings, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith('/accounts/records/a1')).length, 2);
  assert.equal(f.calls.filter(c => c.path.endsWith('/notes/records/query')).length, 2);
});


test('CO-DIR-003 首屏笔记Query等待期间已开始核验原生属性配置', async () => {
  fixture(); const fetch = globalThis.fetch; let release, settingStarted = false;
  globalThis.operatingTest.getSetting = async () => { settingStarted = true; return { value: null }; };
  globalThis.fetch = async (url, init) => { if (new URL(url).pathname.endsWith('/notes/records/query')) await new Promise(resolve => { release = resolve; }); return fetch(url, init); };
  const pending = readDirectorRecords({ recordId: 'a1' });
  for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
  try { assert.equal(settingStarted, true); } finally { release(); await pending; }
});

test('CO-DIR-003 客户GET等待时已读取目标/责任字段目录，不再追加目录往返', async () => {
 fixture(); const fetch = globalThis.fetch; let release, schemaStarted = false;
 globalThis.operatingTest.getSetting = async () => ({ value: { version: 1, customerGoal: 'cf_goal', successOwner: null, conditionsClues: null, successClues: null } });
 globalThis.fetch = async (url, init) => {
  const path = new URL(url).pathname;
  if (path.endsWith('/objects/accounts')) { schemaStarted = true; return Response.json({ object: { objectSlug: 'accounts' }, fields: [{ fieldSlug: 'cf_goal', valueType: 'text', recordReadable: true }] }); }
  if (path.endsWith('/accounts/records/a1')) await new Promise(resolve => { release = resolve; });
  return fetch(url, init);
 };
 const pending = readDirectorRecords({ recordId: 'a1' });
 for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
 try { assert.equal(schemaStarted, true); } finally { release(); await pending; }
});
