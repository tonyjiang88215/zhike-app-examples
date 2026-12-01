import assert from 'node:assert/strict';
import test from 'node:test';
import { formsHost } from '../../opportunity-quotes/tests/helpers/forms.mjs';
import { build } from 'esbuild';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
const bundle = await build({ entryPoints: ['src/app/pages/customer-operations/page.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'functions-and-css', setup(plugin) {
 plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'fixture' }));
 plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
 plugin.onResolve({ filter: /\.css\?inline$/ }, args => ({ path: new URL(args.path.slice(0,-7), 'file://' + args.resolveDir + '/').pathname, namespace: 'css' }));
 plugin.onLoad({ filter: /.*/, namespace: 'css' }, async args => ({ contents: (await import('node:fs/promises')).readFile ? await (await import('node:fs/promises')).readFile(args.path, 'utf8') : '', loader: 'text' }));
} }] });
const customer = (id, name) => ({ id, name, ownerId: null, activityCount: null, lastActivityAt: null, nextFollowupAt: null, overdueTaskCount: null, contactCount: null, openOpportunityCount: null, opportunityStatus: 'ready', quoteStatus: 'ready', opportunities: [{ id:'opportunity-'+id, name:name+'后续合作', stage:'需求确认', amount:60000, closeDate:'2026-11-20', description:'待确认范围', quotes:[] }], events: [{id:'note-'+id,kind:'note',title:name+'项目范围核对',body:'完整经营记录',date:'2026-10-10',status:null}, { id: 'task-' + id, kind: 'task', title: name + '销售经营跟进', body: '原记录执行标准', date: '2026-10-14', status: 'Todo', relatedRecords: [{ objectSlug: 'opportunities', recordId: 'opportunity-' + id }] }, { id: 'activity-' + id, kind: 'activity', title: '客户会议', body: '真实沟通正文', date: '2026-10-08', status: null }], truth: { status: 'ready', reasons: [], facts: [{ title: name + '客户确认事项', evidenceSummary: null, occurredAt: '2026-10-10', evidenceRefs: ['ref-' + id] }], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: '2026-10-10' }, sourceStates: { task: 'ready', note: 'ready', activity: 'ready' }, pendingConditions: null });
const snapshot = (id, amount) => ({ accountId: id, recordId: 'erp-' + id, customerCode: 'code-' + id, snapshotDate: '2026-10-09', contractGross: amount, received: 0, outstanding: 0, overdueReceivables: amount, overdueProjects: 0, contractStatus: '正常', projectCount: 1 });
export async function interactionFixture({ deferEvidence = false, workbenchError = null, deferDirectory = false, deferWorkbench = false, deferSummary = false, evidenceFailures = 0, reviewFailures = 0, rich = false, params = {} } = {}) {
 const calls = [], errors = [], trees = new Map(); let resolveEvidence, resolveDirectory, resolveWorkbench, resolveSummary; const customerResolvers = new Map(); let dialogViewId = ""; const savedReviews = new Map(), submissions = new Map();
 const guest = createGuestRuntime(modules => { const module = { exports: {} }; new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(name => modules[name], module, module.exports); return { extensions: { page: { type: 'page', ...module.exports.default, Page: module.exports.CustomerOperations } } }; }, message => { if (message.type === 'ui_patch') { try { trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch)); } catch (error) { errors.push(error); } } }, {
  invokeHost(operation, input) {
   calls.push({ operation, input });
   if (operation === 'showDialog') queueMicrotask(() => { dialogViewId = 'view-' + input.contentId; guest.mountDialog(dialogViewId, 'page', input.contentId); });
   if (operation === 'closeDialog') queueMicrotask(() => { guest.unmount(dialogViewId); guest.closeDialog(input.contentId); });
   return null;
  },
  async invokeServerFunction(entry, args) {
   calls.push({ entry, args });
   const directory = { items: [customer('a', '合生'), customer('b', '思源')].map(c => rich ? { ...c, truth: { ...c.truth, facts: Array.from({ length: 4 }, (_, i) => ({ ...c.truth.facts[0], title: c.name + '事实' + i })) } } : c), readAt: '2026-10-10T08:00:00Z', accessBasis: 'app-grant' };
   if (entry.endsWith('/read-operating-map')) {
    if (deferDirectory) await new Promise(resolve => { resolveDirectory = resolve; });
    return { directory, erp: { status: 'ready', items: [snapshot('a', 10000), snapshot('b', 0)] }, erpFailed: false };
   }
   if (entry.endsWith('/read-operating-summary')) {
    if (deferSummary) await new Promise(resolve => { resolveSummary = resolve; });
    return { ...directory, items: directory.items.map(c => ({ ...c, summaryOnly: true, events: [], actions: [] })) };
   }
   if (entry.endsWith('/read-operating-workbench')) {
    if (deferWorkbench) await new Promise(resolve => { resolveWorkbench = resolve; customerResolvers.set(args[0].recordId, resolve); });
    if (workbenchError) throw workbenchError;
    return { ...directory, items: directory.items.filter(c => c.id === args[0].recordId) };
   }
   if (entry.endsWith('/read-operating-projects')) return { status: 'ready', sourceId: 'projects', items: [] };
   if (entry.endsWith('/read-operating-relationships')) return { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' };
   if (entry.endsWith('/read-operating-reviews')) return { items: savedReviews.get(JSON.stringify(args[0].cooperation)) ?? [], nextCursor: null, unrecognized: 0 };
   if (entry.endsWith('/save-operating-review')) {
    if (reviewFailures-- > 0) throw new Error('note_save_failed');
    const input = args[0], key = JSON.stringify(input.cooperation);
    let saved = submissions.get(input.submissionId);
    if (!saved) { saved = { ...input.values, noteId: 'review-' + submissions.size, savedAt: '2026-10-13T02:00:00Z', author: '管理者' }; submissions.set(input.submissionId, saved); savedReviews.set(key, [saved, ...(savedReviews.get(key) ?? [])]); }
    return saved;
   }
   if (entry.endsWith('/read-operating-evidence')) {
    if (evidenceFailures > 0) { evidenceFailures--; throw new Error('read_failed'); }
    const result = { sources: [{ objectSlug: 'notes', recordId: 'n', title: '精确来源', excerpt: '原始依据', occurredAt: null }], incomplete: false };
    return deferEvidence ? new Promise(resolve => { resolveEvidence = () => resolve(result); }) : result;
   }
   throw new Error(entry);
  },
 });
 guest.mount('page-view', 'page', { params });
 let forms;
 const settle = async () => { for (let i=0;i<15;i++) await new Promise(resolve => setImmediate(resolve)); if (forms) { await forms.flush(); for (let i=0;i<4;i++) await new Promise(resolve => setImmediate(resolve)); } };
 await settle();
 const nodes = (viewId = 'page-view') => Object.values(trees.get(viewId === 'dialog-view' ? dialogViewId : viewId)?.nodes ?? {});
 const text = (node, viewId = 'page-view') => node ? [node.props.text ?? node.props.children ?? node.props.label ?? '', ...node.children.map(id => text(trees.get(viewId === 'dialog-view' ? dialogViewId : viewId).nodes[id], viewId))].join('') : '';
 const button = label => nodes().find(node => ['button', 'Button', 'TabsTrigger', 'SubmitButton'].includes(node.type) && (text(node) + (node.props['aria-label'] ?? node.props.label ?? '')).includes(label));
 const click = async label => { const node = button(label); assert.ok(node, label); try { if (node.type === 'SubmitButton') await forms.submit(node); else await guest.dispatch('page-view', node.props.onClick.callbackId, [], 'click-' + calls.length); } catch (error) { if (error.message !== 'runtime_callback_expired') throw error; assert.equal(nodes().some(current => current.id === node.id && current.props.onClick?.callbackId === node.props.onClick.callbackId), false, '只有原入口已移除时接受生命周期过期'); } await settle(); };
 const openDialog = async label => {
  const node = nodes().find(n => n.type === 'button' && (label === '切换客户' || n.props.className?.includes('mobile-only')) && text(n).includes(label));
  assert.ok(node, label); void guest.dispatch('page-view', node.props.onClick.callbackId, [], 'open-' + calls.length).catch(error => errors.push(error)); await settle();
 };
 const dialogClick = async label => {
  const node = nodes('dialog-view').find(n => n.type === 'button' && text(n, 'dialog-view').includes(label));
  assert.ok(node, label); await guest.dispatch(dialogViewId, node.props.onClick.callbackId, [], 'dialog-' + calls.length).catch(error => { if (error.message !== 'runtime_callback_expired') throw error; }); await settle();
 };
 const cancelDialog = async () => { const call = calls.filter(c => c.operation === 'showDialog').at(-1); guest.unmount(dialogViewId); guest.closeDialog(call.input.contentId); await settle(); };
 forms = formsHost(nodes, (id, args) => guest.dispatch('page-view', id, args, 'form-' + calls.length)); await settle();
 return { guest, calls, errors, nodes, text, click, forms, savedReviews, openDialog, dialogClick, cancelDialog, settle, resolveCustomer: id => customerResolvers.get(id)?.(), resolveSummary: () => resolveSummary?.(), resolveWorkbench: () => resolveWorkbench?.(), resolveDirectory: () => resolveDirectory?.(), resolveEvidence: () => resolveEvidence?.(), dispose: () => guest.unmount('page-view') };
}
test('CO-002:经营筛选→摘要→复盘→返回保留；无议题与零金额客户可读', async () => {
 const f = await interactionFixture(); try {
  assert.deepEqual(f.errors, []);
  await f.click('回款需要关注'); await f.click('查看合生');
  assert.ok(f.nodes().some(node => node.type === 'aside' && node.props['aria-label'] === '客户经营摘要'));
  await f.click('进入客户经营');
  assert.ok(f.nodes().some(node => node.type === 'TextValue' && node.props.text === '本项合作的依据'));
  await f.click('返回客户组合');
  assert.ok(f.nodes().some(node => node.type === 'TextValue' && node.props.text.includes('客户确认事项')));
  assert.ok(f.nodes().some(node => node.type === 'button' && f.text(node).startsWith('回款需要关注') && node.props.className.includes('selected')));
  await f.click('全部客户'); assert.ok(f.nodes().some(node => node.type === 'button' && f.text(node).includes('思源')));
  assert.equal(f.nodes().some(node => node.type === 'input'), false, '搜索使用 SDK');
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});
test('CO-003:切换客户清除依据；关闭后迟到结果不会恢复旧客户依据', async () => {
 const f = await interactionFixture({ deferEvidence: true }); try {
  await f.click('合生'); await f.click('进入客户经营'); await f.click('查看事实依据'); assert.deepEqual(f.calls.find(call => call.entry?.endsWith('/read-operating-evidence')).args, [{ recordId: 'a', evidenceRefs: ['ref-a'] }]);
  await f.click('关闭'); f.resolveEvidence(); await f.settle();
  assert.equal(f.nodes().some(node => node.type === 'aside' && node.props['aria-label'] === '来源与记录详情'), false);
  assert.equal(f.calls.some(call => /create|update|delete|complete/i.test(call.entry ?? '')), false); assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('不可读客户深链不回退为另一位客户的全景', async () => {
 const f = await interactionFixture({ params: { accountId: 'not-readable' } }); try { assert.ok(f.nodes().some(node => node.type === 'TextValue' && node.props.text === '当前客户未能读取')); assert.equal(f.nodes().some(node => node.type === 'div' && node.props.className === 'detail-header'), false); assert.equal(f.calls.some(call => call.entry?.endsWith('/read-operating-projects')), false); assert.deepEqual(f.errors, []); } finally { f.dispose(); }
});

test('笔记依据保留精确标识，使用受支持的客户入口而不生成非法笔记导航', async () => {
 const f = await interactionFixture(); try { await f.click('合生'); await f.click('进入客户经营'); await f.click('查看事实依据'); assert.ok(f.nodes().some(node => node.type === 'ZhikeLink' && node.props.destination.object === 'accounts' && node.props.destination.recordId === 'a')); assert.ok(f.nodes().some(node => node.type === 'TextValue' && node.props.text === 'n')); assert.deepEqual(f.errors, []); } finally { f.dispose(); }
});


test('复盘选择客户；任务与沟通请求智客原记录；经营页切换不串客户', async () => {
 const f = await interactionFixture(); try {
  await f.click('思源'); await f.click('进入客户经营'); await f.click('查看记录');
  const task = f.nodes().find(node => node.type === 'ZhikeLink' && node.props.destination?.recordId === 'task-b');
  assert.deepEqual(task.props.destination, { kind: 'record', object: 'tasks', recordId: 'task-b' });
  await f.click('关闭'); await f.click('查看客户背景'); await f.click('关闭');
  const activity = f.nodes().find(node => node.type === 'ZhikeLink' && node.props.destination?.object === 'accounts');
  assert.deepEqual(activity.props.destination, { kind: 'record', object: 'accounts', recordId: 'b' });
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});


test('CO-005:地图维度与重点关注跨复盘保留，搜索不改变几何或分母，零值客户仍可进入', async () => {
 const f = await interactionFixture(); try {
  const tiles = () => f.nodes().filter(node => node.type === 'button' && node.props.className?.includes('portfolio-tile '));
  const geometry = () => tiles().map(node => node.props.style);
  const initial = geometry(); assert.equal(initial.length, 1);
  const search = f.nodes().find(node => node.type === 'SearchInput');
  await f.guest.dispatch('page-view', search.props.onValueChange.callbackId, ['思源'], 'locate'); await f.settle();
  assert.deepEqual(geometry(), initial, '定位不重新计算地图面积');
  assert.ok(tiles()[0].props.className.includes('dimmed'));
  await f.click('标记重点关注思源'); await f.click('项目数量');
  assert.equal(tiles().length, 2); await f.click('进入客户经营');
  await f.click('返回客户组合'); assert.ok(f.nodes().some(node => node.type === 'button' && node.props['aria-label'] === '取消重点关注思源')); await f.click('进入客户经营');
  await f.click('合作复盘'); await f.click('返回客户组合');
  assert.equal(tiles().length, 2);
  assert.ok(f.nodes().some(node => node.type === 'SearchInput' && node.props.value === '思源'));
  assert.ok(f.nodes().some(node => node.type === 'button' && f.text(node) === '项目数量' && node.props.className?.includes('selected')));
  assert.equal(f.calls.some(call => /create|update|delete|complete/i.test(call.entry ?? '')), false); assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('并行合作串联商机、任务及任意标题笔记，原生导航对应客户',async()=>{
 const f=await interactionFixture({params:{accountId:'b'}});try {
 const destinations=f.nodes().filter(n=>n.type==='ZhikeLink').map(n=>n.props.destination);
 assert.ok(destinations.some(d=>d.object==='opportunities'&&d.recordId==='opportunity-b'));
 await f.click('查看记录'); assert.ok(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.recordId==='task-b')); await f.click('关闭');
 assert.equal(destinations.some(d=>d.recordId==='opportunity-a'||d.recordId==='task-a'),false);
 await f.click('查看客户背景');assert.ok(f.nodes().some(n=>n.type==='TextValue'&&n.props.text==='完整经营记录'));
 assert.equal(f.calls.some(c=>/create|update|delete|complete/i.test(c.entry??'')),false);assert.deepEqual(f.errors,[]);
 }finally{f.dispose();}
});

test('经营资料后续读取失败保留客户目录与 ERP，不显示权限误诊或永久加载', async () => {
 const f = await interactionFixture({ workbenchError: Object.assign(new Error('read failed'), { code: 'runtime_owner_closed' }) }); try {
  await f.click('进入客户经营');
  assert.ok(f.calls.some(call => call.entry?.endsWith('/read-operating-workbench')));
  assert.ok(f.nodes().some(node => node.props.role === 'alert')); assert.ok(f.nodes().some(node => node.type === 'button' && f.text(node).includes('重试当前客户')));
  await f.click('返回客户组合'); assert.ok(f.nodes().some(node => node.type === 'SearchInput'));
  assert.ok(f.nodes().some(node => f.text(node).includes('合生')));
  assert.equal(f.nodes().some(node => f.text(node).includes('请核对客户与记录读取权限')), false);
  assert.equal(f.nodes().some(node => f.text(node).includes('正在读取经营状态')), false);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('首页仅一次轻量调用；地图先呈现，摘要迟到不阻塞且不提前请求客户正文', async () => {
 const f = await interactionFixture({ deferDirectory: true, deferSummary: true }); try {
  assert.deepEqual(f.calls.filter(c => c.entry).map(c => c.entry.split('/').at(-1)), ['read-operating-map']);
  f.resolveDirectory(); await f.settle();
  assert.ok(f.nodes().some(n => n.type === 'button' && n.props.className?.includes('portfolio-tile ')));
  assert.equal(f.calls.some(c => c.entry?.endsWith('/read-operating-workbench')), false);
  f.resolveSummary(); await f.settle();
  assert.ok(f.nodes().some(n => f.text(n).includes('客户确认事项')));
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('目录先到后进入复盘，经营资料仍读取时不冒充来源失败或零任务', async () => {
 const f = await interactionFixture({ deferWorkbench: true, params: { accountId: 'a' } }); try {
  assert.ok(f.nodes().some(n => f.text(n).includes('正在补充本客户的商机与经营记录')));
  assert.equal(f.nodes().some(n => f.text(n).includes('任务来源未能完整读取')), false);
  assert.equal(f.nodes().some(n => f.text(n).includes('商机资料未能完整读取')), false);
  f.resolveWorkbench(); await f.settle();
  assert.ok(f.nodes().some(n => f.text(n).includes('合生客户确认事项')));
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('选客只请求该客户，返回与再次进入复用会话资料，不请求其他客户正文', async () => {
 const f = await interactionFixture(); try {
  await f.click('进入客户经营');
  let reads = f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench'));
  assert.deepEqual(reads.map(c => c.args), [[{ recordId: 'a' }]]);
  await f.click('返回客户组合'); await f.click('进入客户经营');
  reads = f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench'));
  assert.equal(reads.length, 1);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('选客读取迟到不覆盖当前客户，不预取其他客户也不串任务',async()=>{
 const f=await interactionFixture({deferWorkbench:true,params:{accountId:'a'}});try {
  await f.openDialog('切换客户'); await f.dialogClick('思源');f.resolveCustomer('a');await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.recordId==='task-a'),false);
  f.resolveCustomer('b');await f.settle();
  await f.click('查看记录'); assert.ok(f.nodes().some(n=>n.type==='ZhikeLink'&&n.props.destination.recordId==='task-b'));
  assert.deepEqual(f.calls.filter(c=>c.entry?.endsWith('/read-operating-workbench')).map(c=>c.args[0]),[{recordId:'a'},{recordId:'b'}]);
  assert.deepEqual(f.errors,[]);
 }finally{f.dispose();}
});


test('CO-007:手机客户切换取消保持原客户，确认后仅读取目标客户', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' } }); try {
  await f.openDialog('切换客户');
  assert.ok(f.nodes('dialog-view').some(n => n.type === 'button' && n.props['aria-pressed'] === true && f.text(n, 'dialog-view').includes('合生')));
  await f.cancelDialog();
  assert.ok(f.nodes().some(n => n.type === 'h1' && f.text(n) === '合生'));
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench')).length, 1);
  await f.openDialog('切换客户'); await f.dialogClick('思源');
  assert.ok(f.nodes().some(n => n.type === 'h1' && f.text(n) === '思源'));
  assert.deepEqual(f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench')).map(c => c.args[0].recordId), ['a', 'b']);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('CO-007:手机依据读取失败只重试此来源，不重读地图与客户', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' }, evidenceFailures: 1 }); try {
  await f.openDialog('查看事实依据');
  assert.ok(f.nodes('dialog-view').some(n => n.type === 'div' && n.props.role === 'alert'));
  await f.dialogClick('重新读取此记录');
  assert.ok(f.nodes('dialog-view').some(n => n.type === 'TextValue' && n.props.text === '原始依据'));
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-map')).length, 1);
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench')).length, 1);
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-evidence')).length, 2);
  await f.cancelDialog(); assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('CO-007:手机原记录跳转先关闭 Dialog，再由所属 Page 请求导航', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' } }); try {
  await f.openDialog('查看事实依据'); await f.dialogClick('查看客户资料中的笔记');
  const close = f.calls.findIndex(c => c.operation === 'closeDialog'), navigation = f.calls.findIndex(c => c.operation === 'navigate');
  assert.ok(close >= 0 && navigation > close);
  assert.deepEqual(f.calls[navigation].input, { destination: { kind: 'record', object: 'accounts', recordId: 'a' } });
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('CO-007:复盘失败仅重读所选客户，地图、ERP 和摘要保持会话结果', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' }, workbenchError: new Error('read_failed') }); try {
  await f.click('重试当前客户');
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-map')).length, 1);
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-summary')).length, 1);
  assert.deepEqual(f.calls.filter(c => c.entry?.endsWith('/read-operating-workbench')).map(c => c.args[0].recordId), ['a', 'a']);
  assert.equal(f.calls.some(c => /create|update|delete/.test(c.entry ?? '')), false);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});


test('CO-007:关闭手机阅读层后，迟到依据不会恢复旧层或串入客户复盘', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' }, deferEvidence: true }); try {
  await f.openDialog('查看事实依据'); await f.cancelDialog(); f.resolveEvidence(); await f.settle();
  assert.equal(f.nodes('dialog-view').length, 0);
  assert.ok(f.nodes().some(n => n.type === 'h1' && f.text(n) === '合生'));
  assert.equal(f.nodes().some(n => n.type === 'TextValue' && n.props.text === '原始依据'), false);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('CO-007:客户背景不提前读取事实原文，切客清除已打开的依据', async () => {
 const f = await interactionFixture({ params: { accountId: 'a' }, rich: true }); try {
  assert.equal(f.calls.some(c => c.entry?.endsWith('/read-operating-evidence')), false);
  await f.click('查看事实依据');
  assert.equal(f.calls.filter(c => c.entry?.endsWith('/read-operating-evidence')).length, 1);
  await f.click('关闭');
  await f.openDialog('切换客户'); await f.dialogClick('思源');
  assert.equal(f.nodes().some(n => n.type === 'aside' && n.props['aria-label'] === '来源与记录详情'), false);
  assert.equal(f.nodes().some(n => n.type === 'TextValue' && n.props.text === '原始依据'), false);
  assert.deepEqual(f.errors, []);
 } finally { f.dispose(); }
});

test('LC-003:SDK复盘失败保留输入，原值重试复用提交身份，成功读取保存结论', async () => {
 const f=await interactionFixture({params:{accountId:'a'},reviewFailures:1});try {
  await f.click('复盘这项合作'); await f.click('记录本次复盘');
  const field=label=>f.forms.fields().find(value=>value.label===label);
  await f.forms.change(field('安排、例外与复查条件'),'  继续既有义务，新增投入待客户确认预算。  '); await f.settle();
  await f.forms.change(field('计划复查日期'),'2026-10-20'); await f.settle();
  await f.click('保存本次复盘');
  assert.equal(field('安排、例外与复查条件').value,'  继续既有义务，新增投入待客户确认预算。  ');
  await f.click('保存本次复盘');
  const saves=f.calls.filter(c=>c.entry?.endsWith('/save-operating-review'));
  assert.equal(saves.length,2);assert.equal(saves[0].args[0].submissionId,saves[1].args[0].submissionId);
  assert.deepEqual(saves[1].args[0].cooperation,{kind:'opportunity',recordId:'opportunity-a'});
  assert.ok(f.nodes().some(n=>n.type==='TextValue'&&n.props.text==='继续既有义务，新增投入待客户确认预算。'));
  assert.equal(f.savedReviews.size,1);assert.deepEqual(f.errors,[]);
 }finally{f.dispose();}
});

test('LC-003:切换客户的草稿与保存范围隔离，返回后恢复本项未提交输入',async()=>{
 const f=await interactionFixture({params:{accountId:'a'}});try {
  await f.click('复盘这项合作');await f.click('记录本次复盘');
  await f.forms.change(f.forms.fields().find(value=>value.label==='安排、例外与复查条件'),'合生合作仍需核对验收范围');await f.settle();
  await f.openDialog('切换客户');await f.dialogClick('思源');await f.click('记录本次复盘');
  assert.equal(f.forms.fields().find(value=>value.label==='安排、例外与复查条件').value,'');
  await f.forms.change(f.forms.fields().find(value=>value.label==='安排、例外与复查条件'),'思源合作继续核实客户目标');await f.settle();await f.click('保存本次复盘');
  assert.equal(f.calls.find(c=>c.entry?.endsWith('/save-operating-review')).args[0].recordId,'b');
  await f.openDialog('切换客户');await f.dialogClick('合生');
  assert.equal(f.forms.fields().find(value=>value.label==='安排、例外与复查条件').value,'合生合作仍需核对验收范围');
  assert.deepEqual(f.errors,[]);
 }finally{f.dispose();}
});

test('LC-003:刷新核验来源后独立读取已保存复盘，未保存草稿不会冒充历史',async()=>{
 const f=await interactionFixture({params:{accountId:'a'}});try {
  await f.click('复盘这项合作');await f.click('记录本次复盘');
  await f.forms.change(f.forms.fields().find(value=>value.label==='安排、例外与复查条件'),'已有合同继续履行，后续采购条件待确认');await f.settle();await f.click('保存本次复盘');
  await f.click('刷新资料');
  assert.equal(f.calls.filter(c=>c.entry?.endsWith('/read-operating-reviews')).length,2);
  assert.ok(f.nodes().some(n=>n.type==='TextValue'&&n.props.text==='已有合同继续履行，后续采购条件待确认'));
  assert.equal(f.calls.filter(c=>c.entry?.endsWith('/save-operating-review')).length,1);assert.deepEqual(f.errors,[]);
 }finally{f.dispose();}
});
