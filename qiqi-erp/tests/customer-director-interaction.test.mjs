import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { formsHost } from '../../opportunity-quotes/tests/helpers/forms.mjs';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
const bundle = await build({ entryPoints: ['src/app/pages/customer-operations/DirectorWorkspace.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'server-and-css', setup(plugin) {
  plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'server' }));
  plugin.onLoad({ filter: /.*/, namespace: 'server' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
  plugin.onResolve({ filter: /\.css\?inline$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'css' }));
  plugin.onLoad({ filter: /.*/, namespace: 'css' }, async args => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }));
} }] });
const server = await build({ entryPoints: ['src/server/customer-operations/director-records.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const service = await import(`data:text/javascript;base64,${Buffer.from(server.outputFiles[0].text).toString('base64')}`);
const reviewBundle = await build({ entryPoints: ['src/server/customer-operations/director-review.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@77-zhike/app-sdk/server': resolve('tests/helpers/customer-operations-sdk.mjs') } });
const reviewService = await import(`data:text/javascript;base64,${Buffer.from(reviewBundle.outputFiles[0].text).toString('base64')}`);
const oldFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = oldFetch; delete globalThis.operatingTest; });
const customer = (id, name) => ({ id, name, ownerId: null, opportunityStatus: 'ready', quoteStatus: 'not-configured', opportunities: [{ id: 'o-' + id, name: name + '后续合作', amount: 60000, stage: '需求确认', closeDate: null, description: '分项范围需要核实', quotes: [] }], events: [], truth: { status: 'ready', reasons: [], facts: [], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: '2026-10-14' }, sourceStates: { task: 'ready', note: 'ready', activity: 'ready' }, pendingConditions: null });
function publicApi() {
  const notes = new Map(), ids = new Map(), calls = [], accounts = [customer('a1', '客户甲'), customer('a2', '客户乙')];
  globalThis.operatingTest = { getSetting: async () => ({ value: null }) };
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null; calls.push({ path, method: init.method ?? 'GET' });
    const match = path.match(/\/(accounts|opportunities)\/records\/([^/]+)$/);
    if (match) { const c = accounts.find(c => match[1] === 'accounts' ? c.id === match[2] : c.opportunities.some(o => o.id === match[2])); const opportunity = c?.opportunities.find(o => o.id === match[2]); return c ? Response.json({ objectSlug: match[1], recordId: match[2], displayLabel: opportunity?.name ?? c.name, values: match[1] === 'opportunities' ? { id: match[2], account_id: c.id, description: opportunity.description } : {} }) : Response.json({}, { status: 404 }); }
    if (path.endsWith('/accounts/records')) return Response.json({ items: accounts.map(c => ({ objectSlug: 'accounts', recordId: c.id, displayLabel: c.name, values: {} })), nextCursor: null });
    if (path.endsWith('/notes') && init.method === 'POST') { const key = init.headers['idempotency-key']; let n = ids.get(key); if (!n) { n = { id: { noteId: 'n' + (notes.size + 1) }, ...body, createdAt: `2026-10-14T02:00:${String(notes.size).padStart(2, '0')}Z` }; notes.set(n.id.noteId, n); ids.set(key, n); } return Response.json(n); }
    if (/\/notes\/n\d+$/.test(path)) return Response.json(notes.get(path.split('/').at(-1)));
    if (path.endsWith('/notes/records/query')) return Response.json({ items: [...notes.values()].filter(n => body.filter.$and.every(f => n.title.includes(f.value))).reverse().map(n => ({ objectSlug: 'notes', recordId: n.id.noteId, values: { id: n.id.noteId, content: n.content, title: n.title, related_records: n.relatedRecords, created_at: n.createdAt } })), nextCursor: null });
    throw new Error(path);
  };
  return { accounts, notes, calls };
}
async function fixture(api, { deferMap = false, deferSummary = false, changedDirectory = false, deferWorkbench = false, pagedRecords = false, separateRequired = false, deferProjects = false, erpItems = [], assistantFailure = false, deferAssistant = false } = {}) {
  const calls = [], trees = new Map(), errors = [], assistantCalls = []; let releaseMap, releaseSummary, releaseWorkbench, releaseProjects, releaseAssistant, forms;
  const guest = createGuestRuntime(modules => { const module = { exports: {} }; new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(name => modules[name], module, module.exports); return { extensions: { page: { type: 'page', name: '客户经营', order: 10, variant: 'full', showHeader: false, Page: module.exports.DirectorWorkspace } } }; }, message => { if (message.type === 'ui_patch') trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch)); }, {
    invokeHost: (operation, input) => { if (operation === 'openAssistant') { assistantCalls.push(input); if (assistantFailure) throw new Error('host_unavailable'); if (deferAssistant) return new Promise(resolve => { releaseAssistant = () => resolve(null); }); } return null; },
    async invokeServerFunction(entry, args) {
      calls.push({ entry, args }); const directory = { items: api.accounts, readAt: '2026-10-14', accessBasis: 'app-grant' };
      if (entry.endsWith('read-operating-map')) { if (deferMap) await new Promise(r => { releaseMap = r; }); return { directory, erp: { status: 'ready', items: erpItems }, erpFailed: false }; }
      if (entry.endsWith('read-operating-summary')) { if (deferSummary) await new Promise(r => { releaseSummary = r; }); return changedDirectory ? { ...directory, items: directory.items.slice(0, 1) } : directory; }
      if (entry.endsWith('read-director-review')) {
        const corePromise = reviewService.readDirectorReview(args[0]);
        if (deferWorkbench) await new Promise(r => { releaseWorkbench = r; });
        const value = await corePromise;
        if (separateRequired) { const { history, ...core } = value; return { ...core, status: 'history-separate' }; }
        if (pagedRecords) value.history = { items: [], unrecognized: 0, nextCursor: 'next-page', nativeFields: { [args[0].recordId]: { values: { business_goal: '客户实际业务目标' }, goalField: 'cf_goal', ownerField: null, ownerId: null } } };
        return value;
      }
      if (entry.endsWith('read-director-customer')) {
        if (separateRequired) return { status: 'separate-required' };
        const historyPromise = pagedRecords ? Promise.resolve({ items: [], unrecognized: 0, nextCursor: 'next-page', nativeFields: { [args[0].recordId]: { values: { business_goal: '客户实际业务目标' }, goalField: 'cf_goal', ownerField: null, ownerId: null } } }) : service.readDirectorRecords(args[0]);
        if (deferWorkbench) await new Promise(r => { releaseWorkbench = r; });
        return { status: 'ready', customer: api.accounts.find(c => c.id === args[0].recordId), projects: { status: 'not-configured' }, relationships: { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' }, history: await historyPromise };
      }
      if (entry.endsWith('read-operating-workbench')) { if (deferWorkbench) await new Promise(r => { releaseWorkbench = r; }); return { ...directory, items: api.accounts.filter(c => c.id === args[0].recordId) }; }
      if (entry.endsWith('read-operating-projects')) { if (deferProjects && args[0].recordId === 'a1') { await new Promise(r => { releaseProjects = r; }); return { status: 'ready', sourceId: 's1', items: [{ recordId: 'p1', customerRecordId: 'a1', projectName: '客户甲独有项目', currency: 'CNY' }] }; } return { status: 'not-configured' }; }
      if (entry.endsWith('read-operating-relationships')) return { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' };
      if (entry.endsWith('read-director-records')) { if (pagedRecords && args[0].recordId) return { items: [], unrecognized: 0, nextCursor: args[0].cursor ? null : 'next-page', nativeFields: args[0].cursor ? {} : { [args[0].recordId]: { values: { business_goal: '客户实际业务目标' }, goalField: 'cf_goal', ownerField: null, ownerId: null } } }; return service.readDirectorRecords(args[0]); }
      if (entry.endsWith('save-director-record')) return service.saveDirectorRecord(args[0]);
      throw new Error(entry);
    },
  });
  guest.mount('view', 'page', { params: {} });
  const nodes = () => {
    const all = Object.values(trees.get('view')?.nodes ?? {}), byId = new Map(all.map(n => [n.id, n])), parents = new Map();
    for (const node of all) for (const id of node.children) parents.set(id, node.id);
    return all.filter(node => { let current = node; while (current) { if (current.props.hidden) return false; current = byId.get(parents.get(current.id)); } return true; });
  };
  const text = n => n ? [n.props.text ?? n.props.label ?? '', ...n.children.map(id => text(trees.get('view').nodes[id]))].join('') : '';
  const allText = () => nodes().filter(n => n.type === 'TextValue').map(n => n.props.text).join(' ');
  const settle = async () => { for (let i = 0; i < 18; i++) await new Promise(r => setImmediate(r)); if (forms) { await forms.flush(); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); } };
  forms = formsHost(nodes, (id, args) => guest.dispatch('view', id, args, 'form-' + calls.length));
  const click = async label => { const n = nodes().find(n => ['button', 'Button', 'SubmitButton'].includes(n.type) && text(n).includes(label)); assert.ok(n, label); if (n.type === 'SubmitButton') await forms.submit(n); else { try { await guest.dispatch('view', n.props.onClick.callbackId, [], 'click-' + calls.length); } catch (error) { if (error.message !== 'runtime_callback_expired') throw error; assert.equal(nodes().some(current => current.id === n.id && current.props.onClick?.callbackId === n.props.onClick.callbackId), false); } } await settle(); };
  const set = async (label, value) => { const field = forms.fields().find(f => f.label === label); assert.ok(field, label); await forms.change(field, value); await settle(); };
  await settle();
  return { set, guest, calls, assistantCalls, errors, text: allText, settle, click, forms, releaseMap: () => releaseMap(), releaseSummary: () => releaseSummary(), releaseWorkbench: () => releaseWorkbench(), releaseProjects: () => releaseProjects(), releaseAssistant: () => releaseAssistant(), nodes };
}
test('CO-DIR-003 新版首页先Map，摘要/管理索引独立；不自动读取全部客户复盘', async () => {
  const api = publicApi(), f = await fixture(api, { deferMap: true, deferSummary: true });
  try { assert.deepEqual(f.calls.map(c => c.entry), ['server/functions/read-operating-map']); f.releaseMap(); await f.settle(); assert.ok(f.text().includes('客户经营总览')); assert.equal(f.calls.some(c => /read-operating-(workbench|projects|relationships)/.test(c.entry)), false); f.releaseSummary(); await f.settle(); assert.ok(f.text().includes('客户甲后续合作')); }
  finally { f.guest.unmount('view'); }
});
test('CO-DIR-005 三处正式Guest点击通过SDK打开，完整客户身份隔离，零额外查询或业务写入', async () => {
  const api = publicApi(), f = await fixture(api);
  const packet = r => JSON.parse(r.context.match(/```json\n([\s\S]*)\n```/)[1]);
  try {
    assert.equal(f.assistantCalls.length, 0);
    let before = f.calls.length;
    await f.click('分析当前客户组合');
    assert.equal(f.calls.length, before);
    const portfolio = f.assistantCalls.at(-1); assert.equal(packet(portfolio).customers.length, 2);
    await f.click('客户甲后续合作');
    before = f.calls.length; await f.click('AI 合作复盘');
    const a = f.assistantCalls.at(-1), p = packet(a);
    assert.equal(p.kind, 'cooperation'); assert.equal(p.customers[0].id, 'a1');
    assert.equal(p.customers.length, 1); assert.equal(p.customers[0].opportunities.length, 1);
    assert.equal(p.scope.cooperation.recordId, 'o-a1'); assert.equal(f.calls.length, before);
    await f.click('返回客户经营'); await f.click('客户乙后续合作'); await f.click('AI 合作复盘');
    const b = f.assistantCalls.at(-1); assert.notEqual(a.scenario, b.scenario);
    assert.equal(packet(b).customers[0].id, 'a2');
    await f.click('返回客户经营'); await f.click('客户甲');
    before = f.calls.length; await f.click('AI 客户复盘');
    const client = f.assistantCalls.at(-1), clientPacket = packet(client);
    assert.equal(clientPacket.kind, 'customer'); assert.equal(clientPacket.scope.recordId, 'a1');
    assert.equal(clientPacket.scope.cooperation, null);
    assert.deepEqual(clientPacket.customers.map(c => c.id), ['a1']);
    assert.equal(client.context.includes('客户乙'), false); assert.equal(f.calls.length, before);
    assert.notEqual(client.scenario, a.scenario); assert.notEqual(client.scenario, portfolio.scenario);
    assert.equal(api.notes.size, 0); assert.equal(api.calls.some(c => c.method !== 'GET' && !c.path.endsWith('/query')), false);
    assert.equal(f.errors.length, 0);
  } finally { f.guest.unmount('view'); }
});
test('CO-DIR-005 Host失败保留原资料、可再次调用且无降级业务写入', async () => {
  const api = publicApi(), f = await fixture(api, { assistantFailure: true });
  try {
    await f.click('分析当前客户组合'); assert.equal(f.assistantCalls.length, 1);
    assert.ok(f.text().includes('暂时无法打开智客')); assert.ok(f.text().includes('客户经营总览'));
    await f.click('分析当前客户组合'); assert.equal(f.assistantCalls.length, 2);
    assert.equal(api.notes.size, 0);
  } finally { f.guest.unmount('view'); }
});
test('FIT-ABC-001 Host打开期间项目补齐不丢失已发送概况的覆盖说明，也不偷偷改背景', async () => {
  const api = publicApi(); api.accounts[0].opportunities[0].description = '长依据'.repeat(12000);
  const f = await fixture(api, { deferProjects: true, deferAssistant: true });
  try {
    await f.click('客户甲'); const opening = f.click('AI 客户复盘'); await f.settle();
    assert.equal(f.assistantCalls.length, 1);
    const original = f.assistantCalls[0].context;
    f.releaseProjects(); await f.settle(); f.releaseAssistant(); await opening;
    assert.ok(f.text().includes('概况与来源索引'));
    assert.equal(f.assistantCalls.length, 1); assert.equal(f.assistantCalls[0].context, original);
    assert.equal(api.notes.size, 0);
  } finally { f.guest.unmount('view'); }
});
test('FIT-ABC-001 组合超限仍经SDK打开有覆盖统计的概况，零额外查询且可切单客', async () => {
  const api = publicApi();
  api.accounts.push(...Array.from({ length: 8 }, (_, i) => customer('extra' + i, '其他客户' + i)));
  api.accounts[0].opportunities.push(...Array.from({ length: 100 }, (_, n) => ({ ...customer('big' + n, '大范围合作').opportunities[0], name: '字'.repeat(150) })));
  const f = await fixture(api);
  try {
    const before = f.calls.length;
    await f.click('分析当前客户组合'); assert.equal(f.assistantCalls.length, 1);
    const request = f.assistantCalls[0], packet = JSON.parse(request.context.match(/```json\n([\s\S]*)\n```/)[1]);
    assert.ok(new TextEncoder().encode(request.context).byteLength <= 32768);
    assert.equal(packet.coverage.budget.mode, 'bounded-overview'); assert.equal(f.calls.length, before);
    assert.deepEqual(Object.keys(request).sort(), ['context', 'scenario', 'title']);
    assert.ok(f.text().includes('概况与来源索引'));
    await f.click('客户乙'); await f.click('AI 客户复盘');
    assert.equal(f.assistantCalls.length, 2); assert.ok(f.assistantCalls[1].context.includes('客户乙'));
    assert.equal(api.notes.size, 0);
  } finally { f.guest.unmount('view'); }
});
test('CO-DIR-001/003 正式Guest→SDK表单→实际管理Service→公开Notes→重挂载回读', async () => {
  const api = publicApi(), f = await fixture(api);
  try {
    await f.click('客户甲后续合作'); await f.click('成果与反馈'); await f.click('补一项依据');
    await f.set('共同成功标准', '待与客户核对成功标准与观察方法'); await f.settle(); await f.click('保存待讨论草稿');
    assert.equal(api.notes.size, 1); assert.ok(api.calls.some(c => c.path.endsWith('/notes/n1')));
    await f.click('返回客户经营'); assert.ok(f.text().includes('客户经营总览'));
    await f.click('客户甲后续合作'); await f.click('形成管理安排');
    await f.set('本项结论与重新判断条件', '先核对范围与验收依据，取得材料后再判断追加投入。'); await f.set('下一次行动或经营对话', '与实际业务接口核对成果与支持边界'); await f.settle(); await f.click('保存管理安排');
    assert.equal(api.notes.size, 2); await f.click('管理安排'); assert.ok(f.text().includes('先核对范围与验收依据'));
  } finally { f.guest.unmount('view'); }
  const reopened = await fixture(api);
  try { await reopened.click('管理安排'); await reopened.settle(); assert.ok(reopened.text().includes('与实际业务接口核对成果与支持边界')); assert.equal(api.notes.size, 2); assert.equal(api.calls.some(c => ['PATCH', 'DELETE'].includes(c.method)), false); }
  finally { reopened.guest.unmount('view'); }
});

test('CO-DIR-002 摘要目录变化后清掉旧首屏，刷新重新核验，不保留旧客户', async () => {
  const api = publicApi(), f = await fixture(api, { deferSummary: true, changedDirectory: true });
  try { assert.ok(f.text().includes('客户甲')); f.releaseSummary(); await f.settle(); assert.ok(f.text().includes('客户可读范围已变化')); assert.equal(f.text().includes('客户甲'), false); assert.equal(f.text().includes('客户乙'), false); }
  finally { f.guest.unmount('view'); }
});


test('CO-DIR-003 管理历史不等待合作来源完成；所有来源齐备前不交付管理判断', async () => {
  const api = publicApi(), f = await fixture(api, { deferWorkbench: true });
  try {
    await f.click('客户甲后续合作');
    assert.ok(api.calls.some(c => c.path.endsWith('/notes/records/query')));
    assert.equal(f.text().includes('形成管理安排'), false);
    assert.equal(f.text().includes('AI 合作复盘'), false);
    assert.ok(f.text().includes('客户甲后续合作'));
    assert.ok(f.text().includes('分项范围需要核实'));
    f.releaseWorkbench(); await f.settle();
    assert.ok(f.text().includes('形成管理安排'));
  } finally { f.guest.unmount('view'); }
});


test('CO-DIR-003 多页管理历史保留首屏原生属性，不被续页空配置覆盖', async () => {
  const api = publicApi(), f = await fixture(api, { pagedRecords: true });
  try {
    await f.click('客户甲后续合作');
    assert.equal(f.calls.filter(c => c.entry.endsWith('read-director-records') && c.args[0].recordId === 'a1').length, 1);
    assert.ok(f.text().includes('客户实际业务目标'));
  } finally { f.guest.unmount('view'); }
});


test('CO-DIR-003 普通客户首次读取仅发起一次客户SF，不重复四个运行时往返', async () => {
  const api = publicApi(), f = await fixture(api);
  try {
    const before = f.calls.length; await f.click('客户甲后续合作');
    const selected = f.calls.slice(before);
    assert.deepEqual(selected.map(c => c.entry), ['server/functions/read-director-review']);
    assert.ok(f.text().includes('形成管理安排'));
  } finally { f.guest.unmount('view'); }
});


test('CO-DIR-003 大历史采用既有分页，不重读核心或背景目录', async () => {
  const api = publicApi(), f = await fixture(api, { separateRequired: true });
  try {
    const before = f.calls.length; await f.click('客户甲后续合作');
    assert.deepEqual(f.calls.slice(before).map(c => c.entry), ['server/functions/read-director-review','server/functions/read-director-records']);
    assert.ok(f.text().includes('形成管理安排'));
  } finally { f.guest.unmount('view'); }
});


test('CO-DIR-003 核心复盘先可用，联系人和普通记录只在明确查看时读取', async () => {
  const api = publicApi(), f = await fixture(api);
  try {
    await f.click('客户甲后续合作'); assert.ok(f.text().includes('形成管理安排'));
    assert.equal(f.calls.some(c => /read-operating-(workbench|relationships|projects)/.test(c.entry)), false);
    await f.click('查看客户联系人与负责人');
    assert.equal(f.calls.filter(c => c.entry.endsWith('read-operating-relationships')).length, 1);
    await f.click('来源与客户背景');
    assert.equal(f.calls.filter(c => c.entry.endsWith('read-operating-workbench')).length, 1);
    await f.click('合作概况'); await f.click('来源与客户背景');
    assert.equal(f.calls.filter(c => c.entry.endsWith('read-operating-workbench')).length, 1);
  } finally { f.guest.unmount('view'); }
});

test('CO-DIR-002 切换同客户合作分别核验，不复用另一合作的身份和前提', async () => {
 const api = publicApi(); api.accounts[0].opportunities.push({ ...api.accounts[0].opportunities[0], id: 'o-second', name: '同客户另一项合作', description: '第二合作条件' });
 const f = await fixture(api);
 const choose = async value => {
  const selector = f.nodes().find(n => n.type === 'FilterSelect' && n.props.label === '当前实际合作'); assert.ok(selector);
  try { await f.guest.dispatch('view', selector.props.onValueChange.callbackId, [value], 'choose-cooperation'); } catch (error) { if (error.message !== 'runtime_callback_expired') throw error; assert.equal(f.nodes().some(n => n.id === selector.id && n.props.onValueChange?.callbackId === selector.props.onValueChange.callbackId), false); } await f.settle();
 };
 try {
  await f.click('客户甲后续合作');
  await choose('a1:opportunity:o-second'); assert.ok(f.text().includes('第二合作条件'));
  assert.deepEqual(f.calls.filter(c => c.entry.endsWith('read-director-review')).map(c => c.args[0].cooperation.recordId), ['o-a1','o-second']);
  await choose('a1:opportunity:o-a1'); assert.equal(f.text().includes('第二合作条件'), false);
  assert.equal(f.calls.filter(c => c.entry.endsWith('read-director-review')).length, 2);
 } finally { f.guest.unmount('view'); }
});

test('CO-DIR-004 经营总览→客户→单项合作→实际反馈→安排日期→重挂载保持，并仅按所选客户读项目', async () => {
 const api = publicApi(), f = await fixture(api);
 try {
  await f.click('客户甲');
  assert.deepEqual(f.calls.filter(c => c.entry.endsWith('read-operating-projects')).map(c => c.args[0].recordId), ['a1']);
  assert.equal(f.calls.some(c => c.entry.endsWith('read-operating-workbench')), false);
  await f.click('查看合作'); await f.click('记录客户成果');
  await f.set('客户实际成果', '本期试运行已减少一次人工交接，业务负责人要求继续观察。');
  await f.set('这项记录是什么', 'observed'); await f.set('适用范围、期间与观察方法', '本期试运行；按交接日志逐次核对');
  await f.set('实际确认人、观察人或反馈人', '业务负责人'); await f.set('实际发生日期', '2026-10-14'); await f.set('可回查的材料与认可边界', '本期试运行交接日志；只覆盖已观察环节'); await f.click('保存这项已有依据');
  assert.equal(api.notes.size, 1); assert.ok(api.calls.some(c => c.path.endsWith('/notes/n1')));
  await f.click('形成管理安排'); await f.set('本项结论与重新判断条件', '先完成本期观察，再讨论后续范围。'); await f.set('下一次行动或经营对话', '回顾交接日志'); await f.set('我方计划复查日期', '2026-12-31'); await f.click('保存管理安排');
  assert.equal(api.notes.size, 2); await f.click('经营总览'); assert.ok(f.text().includes('本期试运行已减少一次人工交接')); await f.click('关键日期'); await f.click('未来90天'); assert.ok(f.text().includes('回顾管理安排'));
  assert.equal(f.calls.some(c => c.entry.endsWith('read-operating-projects') && c.args[0].recordId === 'a2'), false);
 } finally { f.guest.unmount('view'); }
 const reopened = await fixture(api);
 try { assert.ok(reopened.text().includes('本期试运行已减少一次人工交接')); await reopened.click('关键日期'); await reopened.click('未来90天'); assert.ok(reopened.text().includes('回顾管理安排')); assert.equal(api.notes.size, 2); assert.equal(api.calls.some(c => ['PATCH','DELETE'].includes(c.method)), false); }
 finally { reopened.guest.unmount('view'); }
});

test('CO-DIR-004 客户甲迟到项目仅进入甲的会话缓存，不污染客户乙；返回甲不重复读项目', async () => {
 const api = publicApi(), f = await fixture(api, { deferProjects: true });
 try {
  await f.click('客户甲'); await f.click('经营总览'); await f.click('客户乙');
  f.releaseProjects(); await f.settle(); assert.equal(f.text().includes('客户甲独有项目'), false); assert.ok(f.text().includes('客户乙后续合作'));
  await f.click('经营总览'); await f.click('客户甲'); assert.ok(f.text().includes('客户甲独有项目'));
  assert.equal(f.calls.filter(c => c.entry.endsWith('read-operating-projects') && c.args[0].recordId === 'a1').length, 1);
 } finally { f.guest.unmount('view'); }
});

test('CO-DIR-004 返回保持分布维度/选择与90天视角，客户入口回到来源目录', async () => {
 const api = publicApi(), f = await fixture(api, { erpItems: [{ accountId: 'a1', recordId: 'e1', contractGross: 100000, outstanding: 10000 }, { accountId: 'a2', recordId: 'e2', contractGross: 50000, outstanding: 30000 }] });
 try {
  await f.click('客户分布'); await f.click('应收余额'); await f.click('客户甲'); await f.click('查看客户'); await f.click('返回客户经营');
  assert.ok(f.nodes().some(n => n.type === 'button' && n.props['aria-label'] === '客户甲，1 万元')); assert.equal(f.nodes().filter(n => n.type === 'TextValue' && n.props.text === '客户甲').length, 2);
  await f.click('关键日期'); await f.click('未来90天'); await f.click('经营概况'); await f.click('客户甲'); await f.click('返回客户经营'); await f.click('关键日期');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()); const end = new Date(Date.parse(day + 'T00:00:00Z') + 89 * 86400000).toISOString().slice(0, 10); assert.ok(f.text().includes(end));
  await f.click('经营总览'); await f.click('客户'); await f.click('进入客户的实际合作'); await f.click('返回客户经营'); assert.ok(f.text().includes('客户与合作'));
 } finally { f.guest.unmount('view'); }
});

test('CO-DIR-004 本项只读条件与另一合作隔离，未保存的表单草稿不覆盖已存依据', async () => {
 const api = publicApi(); api.accounts[0].opportunities.push({ ...api.accounts[0].opportunities[0], id: 'o-second', name: '另一合作' });
 const scope = id => ({ recordId: 'a1', cooperation: { kind: 'opportunity', recordId: id } });
 await service.saveDirectorRecord({ scope: scope('o-a1'), data: { kind: 'premises', values: { conditions: '甲项采购条件', responsibility: '甲项障碍责任', support: '甲项支持需求', support_timing: '甲项时间窗' } }, submissionId: crypto.randomUUID() });
 await service.saveDirectorRecord({ scope: scope('o-second'), data: { kind: 'premises', values: { conditions: '乙项采购条件', responsibility: '乙项障碍责任', support: '乙项支持需求', support_timing: '乙项时间窗' } }, submissionId: crypto.randomUUID() });
 const f = await fixture(api);
 try {
  await f.click('客户甲后续合作'); for (const text of ['甲项采购条件','甲项障碍责任','甲项支持需求','甲项时间窗']) assert.ok(f.text().includes(text)); assert.equal(f.text().includes('乙项采购条件'), false);
  await f.click('补充条件与责任'); await f.set('采购与推进条件', '未保存条件'); await f.click('收起，保留草稿'); assert.ok(f.text().includes('甲项采购条件')); assert.equal(f.text().includes('未保存条件'), false); assert.equal(api.notes.size, 2);
 } finally { f.guest.unmount('view'); }
});
