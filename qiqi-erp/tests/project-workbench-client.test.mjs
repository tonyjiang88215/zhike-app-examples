import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { projectService, fixture as erpFixture, project, task } from './helpers/project-workbench-fixture.mjs';

const built = await build({ entryPoints: ['src/app/pages/project-workbench/page.tsx'], bundle: true, write: false, format: 'cjs', platform: 'browser', target: 'es2016', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, banner: { js: "var Promise = require('@77-zhike/app-sdk/runtime').Promise;" }, plugins: [{ name: 'server-and-css', setup(plugin) {
  plugin.onResolve({ filter: /\.server$/ }, args => ({ path: args.path.split('/').at(-1).replace('.server', ''), namespace: 'server' }));
  plugin.onLoad({ filter: /.*/, namespace: 'server' }, args => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args) => invokeServerFunction('server/functions/${args.path}', args);` }));
  plugin.onResolve({ filter: /\.css\?inline$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'css' }));
  plugin.onLoad({ filter: /.*/, namespace: 'css' }, async args => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }));
} }] });
const services = Object.fromEntries(await Promise.all(['read-project-directory', 'read-project-workbench', 'read-project-finance', 'prepare-project-discussion'].map(async name => [name, (await projectService(`src/server/functions/${name}.server.ts`)).default])));

const selectedStage = f => f.nodes().find(n => n.type === 'button' && n.props['aria-pressed'] === true && typeof n.props.value === 'string' && (['all','unassigned'].includes(n.props.value) || String(n.props['aria-label'] ?? '').startsWith('选择')))?.props.value;
async function fixture({ deferProject = false, deferPrepare = false, assistantFailure = false, manyTasks = false, manyStages = false, largeStages = false, undatedReport = false, confirmClose = true, weekCompleted = false, longSecondProject = false, economicsValue, deferEconomics = false, initialParams = {} } = {}) {
  const businessToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const remap = (value, second) => second ? JSON.parse(JSON.stringify(value).replaceAll('p1', 'p2').replaceAll('s1', 's2').replaceAll('t1', 't2').replaceAll('项目甲', '项目乙').replaceAll('客户甲', '客户乙')) : structuredClone(value);
  let hidden = false, stageRemoved = false;
  const erp = erpFixture({ request: async (_path, q) => {
    const second = q.criteriaStr.includes("'p2'"), p = remap(project, second); let list = [];
    if (manyStages && !stageRemoved) { p.stages.push({ ...p.stages[0], id: `${p.id}-prep`, name: '启动准备', outcome: '启动范围已核对', statusId: 'TaskStatus.completed' }); p.stagesCount = p.stages.length; }
    if (largeStages) { p.stages.push(...Array.from({ length: 40 }, (_, i) => ({ ...p.stages[0], id: `${p.id}-stage-${i + 1}`, name: `阶段${i + 1}` }))); p.stagesCount = p.stages.length; }
    if (q.objectType === 'Project') {
      if (!q.criteriaStr.startsWith('id =')) { list = [p, remap(p, true)]; if (longSecondProject) Object.assign(list[1], { planStartDate: '2020-01-01', planEndDate: '2030-12-31' }); }
      else if (hidden && !second) list = [];
      else if (q.fields.some(f => f.fieldName === 'progress')) list = [{ id: p.id, progressCount: 1, progress: [{ id: second ? 'r2' : 'r1', projectId: p.id, projectStageId: p.projectStageId, ...(undatedReport ? {} : { businessDate: businessToday }), description: second ? '项目乙独有汇报' : '项目甲内部汇报' }] }];
      else if (q.fields.some(f => f.fieldName === 'deliverables')) list = [{ id: p.id, deliverablesCount: 0, deliverables: [] }];
      else list = [p];
    }
    if (q.objectType === 'ProjectSchedule') {
      const tasks = manyTasks ? Array.from({ length: 41 }, (_, i) => ({ ...remap(task, second), id: `t${i + 1}`, name: `任务第${i + 1}项`, assignments: [{ ...task.assignments[0], taskId: `t${i + 1}` }] })) : [remap(task, second)];
      list = [{ id: second ? 'sch2' : 'sch1', projectId: p.id, billStatus: 'BillStatus.effective', tasksCount: tasks.length, tasks }];
    }
    if (weekCompleted && q.objectType === 'Project' && list.length === 2) {
      for (const p of list) p.stages[0].planEndDate = businessToday;
      list[0].stages[0].statusId = 'TaskStatus.done';
    }
    return { data: { list, page: { count: list.length } } };
  } });
  const calls = [], host = [], errors = [], trees = new Map(); let releaseProject, releasePrepare, releaseEconomics;
  const guest = createGuestRuntime(modules => {
    const module = { exports: {} }; new Function('require', 'module', 'exports', built.outputFiles[0].text)(name => modules[name], module, module.exports);
    return { extensions: { page: { type: 'page', name: '项目工作台', order: 20, variant: 'full', showHeader: false, Page: module.exports.ProjectWorkbenchPage } } };
  }, message => {
    if (message.type === 'ui_patch') trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch));
    if (message.type === 'extension_error') errors.push(message);
  }, {
    invokeHost(operation, input) { host.push({ operation, input }); if (operation === 'openAssistant' && assistantFailure) throw new Error('host_unavailable'); return operation === 'confirm' ? confirmClose : null; },
    async invokeServerFunction(entry, args) {
      const name = entry.split('/').at(-1); calls.push({ name, args });
      if (name === 'read-operating-economics') {
        const cached = economicsValue ?? { status: 'ready', epoch: 'e1', currencyCode: 'CNY', capturedAt: '2026-10-18T12:00:00Z', expiresAt: '2026-10-25T12:00:00Z', completed: 2, total: 2, items: [
          { id: 'p1', code: 'P1', name: '项目甲', customerId: 'c1', progressRate: 0.685, income: 1000000, cost: 0, grossProfit: 123000, received: null },
          { id: 'p2', code: 'P1', name: '项目乙', customerId: 'c1', progressRate: 0, income: null, cost: 420000, grossProfit: -320000, received: null },
        ] };
        if (deferEconomics) { deferEconomics = false; await new Promise(r => { releaseEconomics = r; }); }
        return cached;
      }
      if (name === 'refresh-operating-economics') throw new Error('unexpected_report_refresh');
      const value = await services[name](...args);
      if (name === 'read-project-workbench' && args[0].projectId === 'p1' && deferProject) { deferProject = false; await new Promise(r => { releaseProject = r; }); }
      if (name === 'prepare-project-discussion' && deferPrepare) { deferPrepare = false; await new Promise(r => { releasePrepare = r; }); }
      return value;
    },
  });
  guest.mount('view', 'page', { params: initialParams });
  const allNodes = () => Object.values(trees.get('view')?.nodes ?? {});
  const nodes = () => {
    const tree = trees.get('view'), visible = new Set();
    const visit = id => {
      const node = tree.nodes[id];
      if (node.props.style?.display === 'none' || node.props['aria-hidden'] === true) return;
      visible.add(id); node.children.forEach(visit);
    };
    tree?.roots.forEach(visit);
    return allNodes().filter(node => visible.has(node.id));
  };
  const text = node => node ? [node.props.text ?? '', ...node.children.map(id => text(trees.get('view').nodes[id]))].join('') : '';
  const allText = () => nodes().filter(n => n.type === 'TextValue').map(n => n.props.text).join(' ');
  const settle = async () => { await new Promise(r => setTimeout(r, 4)); for (let i = 0; i < 25; i++) await new Promise(r => setImmediate(r)); };
  let sequence = 0;
  const button = label => { const node = nodes().find(n => n.type === 'button' && ((n.props['aria-label'] ?? n.props.label) === label || text(n).trim() === label)); assert.ok(node, `${label}: ${allText().slice(-600)}`); return node; };
  const dispatch = async (node, event, args) => {
    const id = node.props[event].callbackId;
    try { await guest.dispatch('view', id, args, `event-${sequence++}`); }
    catch (error) { if (error.message !== 'runtime_callback_expired') throw error; assert.equal(nodes().some(n => n.id === node.id && n.props[event]?.callbackId === id), false); }
  };
  const fire = label => dispatch(button(label), 'onClick', []);
  const click = async label => { await fire(label); await settle(); };
  const section = async kind => { const labels = { tasks: '任务明细', results: '汇报与成果', finance: '收支明细' }; const label = `展开${labels[kind]}`; if (nodes().some(n => n.type === 'button' && n.props['aria-label'] === label)) await click(label); else assert.ok(nodes().some(n => n.type === 'button' && n.props['aria-label'] === `收起${labels[kind]}`)); };
  const overview = async () => { for (const label of ['任务明细', '汇报与成果', '收支明细']) if (nodes().some(n => n.type === 'button' && n.props['aria-label'] === `收起${label}`)) await click(`收起${label}`); };
  const change = async (predicate, event) => { const node = nodes().find(predicate); assert.ok(node); await dispatch(node, node.type === 'FilterSelect' ? 'onValueChange' : 'onChange', event ? [node.type === 'FilterSelect' ? event.target.value : event] : []); await settle(); };
  await settle();
  return { guest, calls, host, errors, nodes, allNodes, text: allText, nodeText:text, click, section, overview, fire, change, dispatch, settle, hide: () => { hidden = true; }, removeStage: () => { stageRemoved = true; }, async remount(params) { guest.unmount('view'); trees.delete('view'); guest.mount('view', 'page', { params }); await settle(); }, releaseProject: () => releaseProject(), releasePrepare: () => releasePrepare(), releaseEconomics: () => releaseEconomics(), erp };
}

test('明细展开按钮向真实Host节点传递展开状态和受控区域', async () => {
  const f = await fixture();
  try {
    await f.click('项目甲');
    const disclosure = () => f.nodes().find(n => n.type === 'button' && /^(展开|收起)任务明细$/.test(n.props['aria-label'] ?? ''));
    assert.equal(disclosure().props['aria-expanded'], false);
    const controlled = disclosure().props['aria-controls'];
    assert.equal(typeof controlled, 'string');
    await f.section('tasks');
    assert.equal(disclosure().props['aria-expanded'], true);
    assert.equal(disclosure().props['aria-controls'], controlled);
    await f.click('收起任务明细');
    assert.equal(disclosure().props['aria-expanded'], false);
    assert.ok(f.allNodes().some(n => n.props.id === controlled));
  } finally { f.guest.unmount('view'); }
});

test('FIT-OR-003 项目工作台主入口打开项目组合报告，返回保留目录且不自动发送', async () => {
  const f = await fixture();
  try {
    const reads = f.calls.length;
    await f.click('经营分析报告');
    const root = f.nodes().find(n => n.type === 'ConversationRoot' && n.props.agentId === 'operating-report-analyst');
    assert.ok(root);
    const prepared = await f.guest.dispatch('view', root.props.onPrepareTurn.callbackId, [{ text: '报告', references: [] }], 'portfolio-report');
    assert.equal(prepared.context.scope, 'portfolio');
    assert.equal(prepared.context.profile, 'project-portfolio');
    assert.equal(prepared.context.projectId, undefined);
    assert.equal(f.host.some(c => c.operation === 'conversation' && c.input.operation === 'send'), false);
    await f.click('返回工作台');
    assert.ok(f.text().includes('项目甲'));
    assert.equal(f.calls.length, reads);
    await f.click('项目甲');
    await f.click('问智客');
    assert.ok(f.nodes().some(n => n.type === 'ConversationRoot' && n.props.agentId === 'project-assistant'));
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 正式 Page→Guest→SF→ERP→来源与按需展开明细→项目AI入口', async () => {
  const f = await fixture();
  try {
    assert.deepEqual(f.calls.map(c => c.name), ['read-project-directory']);
    await f.click('项目甲'); assert.ok(f.text().includes('交付路径')); assert.ok(f.text().includes('68.5%'));
    await f.section('tasks'); assert.ok(f.text().includes('编写诊断'));
    await f.click('编写诊断'); assert.ok(f.text().includes('任务资源计划工时')); assert.ok(f.text().includes('24 小时')); await f.click('返回项目审阅');
    await f.section('results'); assert.ok(f.text().includes('项目甲内部汇报'));
    await f.section('finance'); assert.ok(f.calls.some(c => c.name === 'read-project-finance'));
    await f.click('问智客');
    assert.ok(f.nodes().some(n => n.type === 'ConversationRoot' && n.props.agentId === 'project-assistant'));
    assert.equal(f.host.some(h => h.operation === 'openAssistant'), false);
    assert.ok(f.erp.calls.every(c => c.path === '/v2/list')); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 甲读取迟到不覆盖乙，刷新失权清除旧资料', async () => {
  const f = await fixture({ deferProject: true });
  try {
    await f.click('项目甲'); await f.click('返回项目目录'); await f.click('项目乙');
    assert.ok(f.text().includes('项目乙')); f.releaseProject(); await f.settle();
    assert.equal(f.text().includes('项目甲'), false);
    await f.click('返回项目目录'); await f.click('项目甲'); f.hide(); await f.click('刷新项目');
    assert.ok(f.text().includes('项目资料暂不可用')); assert.equal(f.text().includes('负责人甲'), false);
    assert.equal(f.host.some(h => h.operation === 'openAssistant'), false); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 大项目任务分批可操作并可进入项目AI对话', async () => {
  const f = await fixture({ manyTasks: true });
  try {
    await f.click('项目甲'); await f.section('tasks');
    assert.equal(f.text().includes('任务第21项'), false); await f.click('下页任务'); assert.ok(f.text().includes('任务第21项'));
    await f.click('任务第21项'); assert.ok(f.text().includes('任务资源计划工时')); assert.ok(f.text().includes('24 小时')); await f.click('返回项目审阅');
    await f.click('问智客'); assert.ok(f.nodes().some(n => n.type === 'ConversationRoot'));
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 图表 tooltip 可聚焦、点按及 Escape 关闭，阶段回查和项目切换保持正确身份', async () => {
  const f = await fixture();
  try {
    await f.click('展开项目甲阶段');
    const trigger = () => f.nodes().find(n => n.type === 'button' && (n.props['aria-label'] ?? n.props.label) === '项目甲 · 诊断阶段详情');
    assert.ok(trigger());
    await f.dispatch(trigger(), 'onFocus', []); await f.settle();
    assert.equal(trigger().props['aria-expanded'], true);
    const tip = f.nodes().find(n => n.props.role === 'tooltip' && n.props.id === trigger().props['aria-describedby']);
    assert.ok(tip); assert.ok(f.nodes().some(n => n.props.text === '成果要求'));
    await f.dispatch(trigger(), 'onKeyDown', [{ key: 'Escape' }]); await f.settle();
    assert.equal(trigger().props['aria-expanded'], false);
    await f.dispatch(trigger(), 'onClick', []); await f.settle();
    assert.equal(trigger().props['aria-expanded'], true);
    await f.dispatch(trigger(), 'onBlur', []); await f.settle();
    assert.equal(trigger().props['aria-expanded'], false);
    await f.click('项目甲'); await f.click('诊断'); await f.click('查看所选阶段记录'); assert.ok(f.text().includes('阶段成果说明'));
    await f.click('返回项目审阅'); await f.click('返回项目目录'); await f.click('项目乙');
    assert.equal(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目甲 · 诊断阶段详情'), false);
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 时间尺度、前后周期、今天及适应项目改变日期范围，不触发 ERP 重读', async () => {
  const f = await fixture();
  try {
    const range = () => { const n = f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '显示时间范围'); return n?.children.map(id => f.nodes().find(n => n.id === id)?.props.text ?? '').join(''); };
    const scale = () => f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '时间尺度');
    assert.ok(scale()); assert.equal(scale().props.value, 'month');
    await f.click('今天');
    const initial = range(); assert.ok(initial);
    const calls = f.calls.length;
    await f.change(n => n.id === scale().id, { target: { value: 'week' } }); assert.notEqual(range(), initial);
    const week = range(); await f.click('后移一周'); assert.notEqual(range(), week);
    await f.click('前移一周'); assert.equal(range(), week);
    await f.click('今天'); assert.notEqual(range(), initial); assert.equal(scale().props.value, 'week');
    const anchorDates = range().match(/\d{4}-\d{2}-\d{2}/g);
    await f.change(n => n.id === scale().id, { target: { value: 'year' } }); assert.notEqual(range(), initial); const yearDates = range().match(/\d{4}-\d{2}-\d{2}/g); assert.ok(yearDates?.length === 2);
    assert.ok(yearDates[0] < anchorDates[0] && yearDates[1] > anchorDates[1]);
    await f.click('定位项目甲计划'); assert.equal(scale().props.value, 'fit');
    const trigger = f.nodes().find(n => n.type === 'button' && (n.props['aria-label'] ?? n.props.label) === '项目甲 · 诊断阶段详情');
    await f.dispatch(trigger, 'onFocus', []); await f.settle();
    assert.ok(f.nodes().find(n => n.props.id === trigger.props['aria-describedby'] && n.props.role === 'tooltip'));
    assert.equal(f.calls.length, calls); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 总览平移与缩放、展开保留窗口，详情出栈恢复同一选区', async () => {
  const f = await fixture({ manyStages: true });
  const control = label => f.nodes().find(n => (n.type === 'Slider' && ['移动时间选区', '时间选区结束'].includes(label)) || (n.props['aria-label'] ?? n.props.label) === label);
  try {
    const calls = f.calls.length;
    const viewport = control('可双向滚动的项目时间线').id;
    const oldRange = control('移动时间选区').props.valueTexts.join(' 至 ');
    let pan = control('移动时间选区');
    await f.dispatch(pan, 'onValueChange', [{ value: pan.props.value.map(n => n + 14), handle: 'range' }]); await f.settle();
    const moved = control('移动时间选区').props.valueTexts.join(' 至 ');
    assert.equal(control('移动时间选区').id, pan.id);
    assert.notEqual(moved, oldRange);
    await f.click('展开项目甲阶段');
    assert.equal(control('移动时间选区').props.valueTexts.join(' 至 '), moved);
    assert.equal(control('可双向滚动的项目时间线').id, viewport);
    const finish = control('时间选区结束');
    await f.dispatch(finish, 'onValueChange', [{ value: [finish.props.value[0], finish.props.value[1] + 7], handle: 'end' }]); await f.settle();
    assert.equal(control('时间尺度').props.value, 'custom');
    const resized = control('移动时间选区').props.valueTexts.join(' 至 ');
    await f.click('收起项目甲阶段'); await f.click('展开项目乙阶段');
    assert.equal(control('移动时间选区').props.valueTexts.join(' 至 '), resized);
    assert.equal(control('可双向滚动的项目时间线').id, viewport);
    assert.equal(f.calls.length, calls);
    await f.click('项目乙');
    await f.click('返回项目目录');
    assert.equal(control('可双向滚动的项目时间线').id, viewport);
    assert.equal(f.host.filter(h => h.operation === 'navigate').length, 0);
    assert.equal(control('移动时间选区').props.valueTexts.join(' 至 '), resized);
    assert.equal(control('时间尺度').props.value, 'custom');
    assert.deepEqual(f.errors, []); assert.ok(f.erp.calls.every(c => c.path === '/v2/list'));
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 SDK 日期表单提交后跨年定位且保留窗口天数', async () => {
  const f = await fixture();
  try {
    const form = f.nodes().find(n => n.type === 'Form' && n.props.schema.fields.date);
    const input = f.nodes().find(n => n.type === 'PlainDateInput' && n.props.formId === form.props.formId);
    assert.ok(input);
    assert.ok(f.nodes().some(n => n.type === 'SubmitButton' && n.props.formId === form.props.formId));
    const calls = f.calls.length;
    await f.dispatch(form, 'onSubmit', [{ date: '2026-12-25' }]); await f.settle();
    assert.equal(f.nodes().find(n => n.type === 'Slider').props.valueTexts.join(' 至 '), '2026-12-10 至 2027-01-09');
    assert.equal(f.calls.length, calls); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 阶段查看跨明细继承，切项目和刷新失效不能带入旧阶段', async () => {
  const f = await fixture({ manyStages: true });
  try {
    await f.click('项目甲'); assert.equal(f.nodes().some(n => (n.props.label ?? n.props['aria-label']) === '查看阶段'), false); await f.click('选择启动准备阶段');
    const reads = f.calls.filter(c => c.name === 'read-project-workbench').length;
    await f.section('tasks');
    assert.equal(selectedStage(f), 'p1-prep');
    assert.equal(f.text().includes('编写诊断'), false);
    await f.section('results');
    assert.equal(selectedStage(f), 'p1-prep');
    assert.equal(f.text().includes('项目甲内部汇报'), false);
    await f.section('finance');
    assert.equal(selectedStage(f), 'p1-prep');
    assert.equal(f.calls.filter(c => c.name === 'read-project-workbench').length, reads);
    await f.overview(); await f.click('查看所选阶段记录');
    assert.ok(f.text().includes('启动范围已核对'), f.text()); await f.click('返回项目审阅');
    f.removeStage(); await f.click('刷新项目'); await f.section('tasks');
    assert.equal(selectedStage(f), 'all');
    assert.ok(f.text().includes('编写诊断'));
    await f.click('返回项目目录'); await f.click('项目乙'); await f.section('tasks');
    assert.equal(selectedStage(f), 'all');
    assert.equal(f.nodes().some(n => n.type === 'option' && n.props.value === 'p1-prep'), false);
    assert.ok(f.erp.calls.every(c => c.path === '/v2/list')); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 清单与时间线共用筛选，项目往返保留分组和视图，不增加读取', async () => {
  const f = await fixture();
  try {
    await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'list' } });
    await f.change(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '项目分组', { target: { value: 'owner' } });
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'项目甲'}}]); await f.settle();
    assert.equal(f.text().includes('项目乙'), false);
    await f.click('项目甲'); await f.click('返回项目目录');
    assert.equal(f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '项目分组').props.value, 'owner');
    assert.ok(f.nodes().some(n => n.type === 'DataTable' && n.props.label === '项目目录' && n.props.model.columns.length === 6));
    const calls = f.calls.length; await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'timeline' } });
    assert.equal(f.text().includes('项目乙'), false); assert.equal(f.calls.length, calls);
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 目录条件经详情 Stack 返回仍保留，时间线范围与展开也不重建', async () => {
  const f = await fixture();
  const select = label => f.nodes().find(n => ((n.props['aria-label'] ?? n.props.label) ?? (n.type === 'ScrollViewport' ? n.props.label : undefined)) === label);
  try {
    await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'list' } });
    await f.change(n => n === select('项目分组'), { target: { value: 'owner' } });
    await f.change(n => n === select('项目排序'), { target: { value: 'late' } });
    await f.click('项目甲'); await f.click('返回项目目录');
    assert.ok(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目目录'));
    assert.equal(select('项目分组').props.value, 'owner');
    assert.equal(select('项目排序').props.value, 'late');
    await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'timeline' } }); await f.click('展开项目甲阶段');
    await f.change(n => n === select('时间尺度'), { target: { value: 'quarter' } });
    await f.click('后移一季度');
    const range = f.text().replace(/\s+/g, ' ').match(/\d{4}-\d{2}-\d{2} — \d{4}-\d{2}-\d{2}/)?.[0];
    assert.ok(range);
    await f.click('项目甲'); await f.click('返回项目目录');
    assert.equal(select('时间尺度').props.value, 'quarter');
    assert.equal(select('定位项目').props.value, 'p1');
    assert.ok(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '收起项目甲阶段'));
    assert.ok(f.text().replace(/\s+/g, ' ').includes(range)); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 任务筛选与第二页收起重开保留，切项目恢复默认', async () => {
  const f = await fixture({ manyTasks: true });
  try {
    await f.click('项目甲'); await f.section('tasks');
    await f.click('下页任务'); await f.section('results'); await f.section('tasks');
    assert.ok(f.text().includes('任务第21项'));
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'任务第21项'}}]); await f.settle();
    await f.click('任务第21项'); await f.click('返回项目审阅');
    await f.overview(); await f.section('tasks');
    assert.equal(f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox').props.defaultValue, '任务第21项');
    await f.click('返回项目目录'); await f.click('项目乙'); await f.section('tasks');
    assert.equal(f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox').props.defaultValue, '');
    assert.ok(f.text().includes('任务第1项')); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 本周关注项和筛选同口径，空结果可清除，非法地址不恢复旧定位', async () => {
  const f = await fixture({ weekCompleted: true });
  try {
    await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'list' } });
    const summary = f.nodes().find(n => n.type === 'FilterSelect' && n.props.label === '项目筛选');
    assert.ok(summary); await f.dispatch(summary, 'onValueChange', ['week']); await f.settle();
    assert.equal(f.text().includes('项目甲'), false); assert.ok(f.text().includes('项目乙'));
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'不匹配'}}]); await f.settle();
    await f.click('清除本页筛选'); assert.ok(f.text().includes('项目甲')); assert.ok(f.text().includes('项目乙'));
    await f.remount({ directory: '{bad json', timeline: '["project","quarter","2026-02-31","outside",true,0]' });
    assert.equal(f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '定位项目').props.value, '__locate__');
    assert.equal(f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '时间尺度').props.value, 'quarter');
    assert.deepEqual(f.errors, []); assert.ok(f.erp.calls.every(c => c.path === '/v2/list'));
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 连续修改控件完成原事件，不用失效回调伪装成功', async () => {
  const f = await fixture(); let seq = 0;
  const change = async (label, value) => {
    const n = f.nodes().find(n => ((n.props['aria-label'] ?? n.props.label) ?? (n.type === 'ScrollViewport' ? n.props.label : undefined)) === label);
    await f.guest.dispatch('view', n.props.onValueChange.callbackId, [value], `strict-${seq++}`);
    await f.settle();
  };
  try {
    const group = f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '项目分组');
    const sort = f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '项目排序');
    await f.guest.dispatch('view', group.props.onValueChange.callbackId, ['owner'], 'inflight-group');
    await f.settle();
    await f.guest.dispatch('view', sort.props.onValueChange.callbackId, ['late'], 'inflight-sort');
    await f.settle();
    await change('时间尺度', 'quarter'); await change('定位项目', 'p1');
    await f.click('项目甲'); await f.click('全部阶段'); await change('近况期间', '7d');
    await f.section('tasks'); await change('任务执行筛选', 'open');
    assert.equal(f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '任务执行筛选').props.value, 'open');
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 选择阶段联动交付来源，任务筛选不丢失未关联与未知状态的入口', async () => {
  const f = await fixture({ manyStages: true, manyTasks: true });
  try {
    await f.click('项目甲'); await f.click('启动准备');
    await f.click('查看所选阶段记录'); assert.ok(f.text().includes('启动范围已核对'), f.text());
    await f.click('返回项目审阅'); await f.section('tasks');
    await f.click('未关联阶段');
    assert.equal(f.text().includes('任务第1项'), false);
    assert.equal(f.nodes().some(n => n.type === 'button' && f.nodeText(n).trim() === '查看所选阶段记录'), false);
    assert.equal(f.nodes().some(n => n.type === 'button' && f.nodeText(n).trim() === '本阶段任务'), false);
    await f.click('全部阶段');
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox'); await f.dispatch(search, 'onInput', [{currentTarget:{value:'任务第21项'}}]); await f.settle();
    await f.click('任务第21项'); assert.ok(f.text().includes('任务资源计划工时')); assert.ok(f.text().includes('24 小时'));
    await f.click('返回项目审阅'); await f.section('results');
    await f.click('选择启动准备阶段');
    assert.equal(f.text().includes('项目甲内部汇报'), false);
    await f.click('全部阶段');
    assert.ok(f.text().includes('项目甲内部汇报'));
    await f.section('finance'); await f.click('启动准备');
    assert.ok(f.text().includes('启动范围已核对'), f.text());
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 阶段摘要聚焦与Esc关闭，选择动作独立且保留来源回查', async () => {
  const f = await fixture({ manyStages: true });
  try {
    await f.click('项目甲');
    const toggle = () => f.nodes().find(n => n.type === 'button' && n.props['aria-label'] === '查看启动准备摘要');
    const wrapper = () => f.nodes().find(n => n.type === 'span' && n.children.includes(toggle().id));
    const before = wrapper(); assert.ok(before);
    await f.guest.dispatch('view', before.props.onFocus.callbackId, [], 'focus-preview'); await f.settle();
    await f.click('查看启动准备摘要'); assert.equal(toggle().props['aria-expanded'], true);
    await f.guest.dispatch('view', before.props.onKeyDown.callbackId, [{ key: 'Escape' }], 'escape-preview'); await f.settle();
    assert.equal(toggle().props['aria-expanded'], false);
    await f.click('启动准备');
    assert.equal(selectedStage(f), 'p1-prep');
    await f.click('查看所选阶段记录'); assert.ok(f.text().includes('启动范围已核对'), f.text());
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 甘特图父子展开全部阶段，定位与今天分开，收起不留其他项目读数', async () => {
  const f = await fixture({ manyStages: true });
  try {
    const calls = f.calls.length;
    assert.equal(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目甲 · 启动准备阶段详情'), false);
    await f.click('展开项目甲阶段');
    const phase = () => f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '项目甲 · 启动准备阶段详情');
    assert.ok(phase());
    const old = phase();
    await f.guest.dispatch('view', old.props.onFocus.callbackId, [], 'gantt-phase-focus'); await f.settle();
    await f.guest.dispatch('view', old.props.onClick.callbackId, [], 'gantt-phase-click'); await f.settle();
    assert.equal(phase().props['aria-expanded'], true);
    await f.guest.dispatch('view', old.props.onKeyDown.callbackId, [{ key: 'Escape' }], 'gantt-phase-escape'); await f.settle();
    assert.equal(phase().props['aria-expanded'], false);
    await f.click('今天');
    assert.equal(f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '时间尺度').props.value, 'month');
    await f.click('定位项目甲计划');
    assert.equal(f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '定位项目').props.value, 'p1');
    await f.click('查看全部项目计划');
    assert.equal(f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '定位项目').props.value, '__locate__');
    await f.click('展开项目乙阶段');
    assert.equal(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目甲 · 启动准备阶段详情'), false);
    assert.ok(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目乙 · 启动准备阶段详情'));
    await f.click('收起项目乙阶段');
    assert.equal(f.nodes().some(n => (n.props['aria-label'] ?? n.props.label) === '项目乙 · 启动准备阶段详情'), false);
    assert.equal(f.calls.length, calls); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 极多阶段可逐批查看，筛选清除旧定位与浮层且不重读 ERP', async () => {
  const f = await fixture({ largeStages: true });
  try {
    const calls = f.calls.length;
    await f.click('展开项目甲阶段');
    const lastPhase = () => f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '项目甲 · 阶段40阶段详情');
    assert.equal(lastPhase(), undefined);
    await f.click('下页阶段'); assert.ok(lastPhase());
    await f.dispatch(lastPhase(), 'onFocus', []); await f.settle();
    assert.equal(lastPhase().props['aria-expanded'], true);
    await f.click('上页阶段'); assert.equal(lastPhase(), undefined);
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'项目乙'}}]); await f.settle();
    assert.equal(f.nodes().find(n => n.type === 'FilterSelect' && (n.props['aria-label'] ?? n.props.label) === '定位项目').props.value, '__locate__');
    assert.equal(f.nodes().some(n => String((n.props['aria-label'] ?? n.props.label) ?? '').startsWith('项目甲 · ')), false);
    assert.equal(f.calls.length, calls); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});


test('FIT-PW-003 真实宿主参数重挂载后仍保留阶段，本阶段快捷入口和未关联范围不丢失', async () => {
  const f = await fixture({ manyStages: true });
  try {
    await f.click('项目甲'); await f.click('启动准备');
    await f.click('本阶段任务');
    assert.equal(selectedStage(f), 'p1-prep');
    await f.remount({ projectId: 'p1', tab: 'tasks', stage: 'p1-prep' });
    assert.equal(selectedStage(f), 'p1-prep');
    assert.equal(f.text().includes('编写诊断'), false);
    await f.section('results');
    assert.equal(selectedStage(f), 'p1-prep');
    await f.click('未关联阶段');
    await f.overview();
    assert.equal(selectedStage(f), 'unassigned');
    assert.equal(f.text().includes('编写诊断'), false);
    await f.click('返回项目目录'); await f.click('项目乙');
    assert.equal(selectedStage(f), 'all');
    await f.remount({ projectId: 'p2', stage: 'p1-prep' });
    assert.equal(selectedStage(f), 'all');
    assert.equal(f.nodes().some(n => n.type === 'option' && n.props.value === 'p1-prep'), false);
    assert.ok(f.erp.calls.every(c => c.path === '/v2/list')); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 近况期间随宿主重挂载保留，阶段和期间进入AI背景且不在切换时重读', async () => {
  const f = await fixture({ manyStages: true });
  try {
    await f.click('项目甲');
    assert.equal(selectedStage(f), 'all');
    const reads = f.calls.length;
    await f.change(n => (n.props['aria-label'] ?? n.props.label) === '近况期间', { target: { value: '7d' } });
    await f.click('选择启动准备阶段');
    assert.equal(f.calls.length, reads);
    await f.click('本阶段任务');
    await f.remount({ projectId: 'p1', tab: 'tasks', stage: 'p1-prep', reviewPeriod: '7d' }); await f.overview();
    assert.equal(f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '近况期间').props.value, '7d');
    assert.equal(selectedStage(f), 'p1-prep');
    await f.click('问智客');
    const root = f.nodes().find(n => n.type === 'ConversationRoot');
    const prepared = await f.guest.dispatch('view', root.props.onPrepareTurn.callbackId, [{ text: '这个阶段近况如何？', references: [] }], 'scope-check');
    assert.equal(prepared.context.stage, 'p1-prep'); assert.equal(prepared.context.period, '7d');
    await f.click('查看当前项目：项目甲'); await f.click('返回项目目录'); await f.click('项目乙');
    assert.equal(f.nodes().find(n => (n.props['aria-label'] ?? n.props.label) === '近况期间').props.value, '30d');
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 筛选移除跨年项目后总览收束到当前来源，主图日期窗口保持', async () => {
  const f = await fixture({ longSecondProject: true });
  const pan = () => f.nodes().find(n => n.type === 'Slider');
  try {
    const max = pan().props.max, range = pan().props.valueTexts.join(' 至 '), calls = f.calls.length;
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'项目甲'}}]); await f.settle();
    assert.ok(pan().props.max < max);
    assert.equal(pan().props.valueTexts.join(' 至 '), range);
    assert.equal(f.calls.length, calls); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 原生横滑与总览双向联动，旧定位快照失效，容器改变保留日期和亚日位置', async()=>{
 const f=await fixture({manyStages:true});
 const viewport=()=>f.nodes().find(n=>n.type==='ScrollViewport');
 const pan=()=>f.nodes().find(n=>n.type==='Slider');
 let sequence=0;
 const snapshot=async(left,width=1200,id=viewport().props.request?.id??null,top=0)=>{
  const n=viewport();await f.dispatch(n,'onViewportChange',[{scrollLeft:left,scrollTop:top,clientWidth:width,clientHeight:500,scrollWidth:n.props.contentStyle.width,scrollHeight:1000,sequence:++sequence,reason:'scroll',appliedRequestId:id}]);await f.settle();
 };
 try{
  const calls=f.calls.length;
  await snapshot(0);let command=viewport().props.request;assert.ok(command);
  await snapshot(command.left);const before=pan().props.valueTexts.join(' 至 '),nodeId=viewport().id;
  const dates=before.split(' 至 '),days=Math.round((Date.parse(dates[1])-Date.parse(dates[0]))/86400000)+1,ppd=(1200-520)/days;
  await snapshot(command.left+ppd*7.25);
  const moved=pan().props.valueTexts.join(' 至 ');assert.notEqual(moved,before);assert.equal(viewport().props.request.id,command.id);
  const manualLeft=command.left+ppd*7.25;
  await f.click('后移一周');const next=viewport().props.request;
  assert.ok(next.id>command.id);assert.ok(Math.abs(next.left-manualLeft-ppd*7)<.01);
  const target=pan().props.valueTexts.join(' 至 ');await snapshot(manualLeft,1200,command.id);assert.equal(pan().props.valueTexts.join(' 至 '),target);
  await snapshot(next.left);await snapshot(next.left,1000,next.id);
  command=viewport().props.request;assert.ok(command.id>next.id);await snapshot(command.left,1000,command.id);
  assert.equal(pan().props.valueTexts.join(' 至 '),target);assert.equal(viewport().id,nodeId);
  await f.click('展开项目甲阶段');assert.equal(viewport().props.request.id,command.id);assert.equal(pan().props.valueTexts.join(' 至 '),target);
  const total=pan(),fraction=total.props.value[0]%1;await f.dispatch(total,'onValueChange',[{value:total.props.value.map(n=>n+5),handle:'range'}]);await f.settle();
  assert.ok(Math.abs(pan().props.value[0]%1-fraction)<1e-8);assert.equal(pan().props.value[1]-pan().props.value[0],days);
  assert.equal(pan().id,total.id);assert.ok(viewport().props.request.id>command.id);assert.equal(f.calls.length,calls);assert.deepEqual(f.errors,[]);
 }finally{f.guest.unmount('view');}
});

test('FIT-PW-003 详情入栈和返回保留目录实例、时间与筛选，返回不重读目录', async () => {
  const f = await fixture({ manyStages: true });
  try {
    const search = f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox');
    await f.dispatch(search, 'onInput', [{currentTarget:{value:'项目甲'}}]); await f.settle();
    await f.click('展开项目甲阶段'); await f.click('后移一周');
    const viewport = f.nodes().find(n => n.type === 'ScrollViewport');
    await f.dispatch(viewport, 'onViewportChange', [{ sequence: 1, reason: 'mount', clientWidth: 1200, clientHeight: 500, scrollWidth: viewport.props.contentStyle.width, scrollHeight: 2000, scrollLeft: 0, scrollTop: 0, appliedRequestId: null }]); await f.settle();
    const positioned = f.nodes().find(n => n.id === viewport.id), command = positioned.props.request;
    await f.dispatch(positioned, 'onViewportChange', [{ sequence: 2, reason: 'scroll', clientWidth: 1200, clientHeight: 500, scrollWidth: positioned.props.contentStyle.width, scrollHeight: 2000, scrollLeft: command.left, scrollTop: 180, appliedRequestId: command.id }]); await f.settle();
    const range = f.nodes().find(n => n.type === 'Slider').props.valueTexts;
    await f.click('项目甲');
    assert.equal(f.host.filter(h => h.operation === 'navigate').length, 0);
    assert.ok(f.allNodes().some(node => node.id === viewport.id));
    assert.equal(f.nodes().some(node => node.id === viewport.id), false);
    const covered = f.allNodes().find(node => node.id === viewport.id);
    await f.dispatch(covered, 'onViewportChange', [{ sequence: 3, reason: 'resize', clientWidth: 1200, clientHeight: 0, scrollWidth: positioned.props.contentStyle.width, scrollHeight: 0, scrollLeft: 0, scrollTop: 0, appliedRequestId: command.id }]); await f.settle();
    await f.click('返回项目目录');
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 1);
    assert.equal(f.nodes().find(n => n.type === 'ScrollViewport').id, viewport.id);
    const restored = f.nodes().find(n => n.id === viewport.id).props.request;
    assert.ok(restored.id > command.id);
    assert.equal(restored.top, 180);
    assert.equal(f.nodes().find(n => n.type === 'input' && n.props.role === 'searchbox').props.defaultValue, '项目甲');
    assert.deepEqual(f.nodes().find(n => n.type === 'Slider').props.valueTexts, range);
    assert.ok(f.nodes().some(n => n.type === 'button' && n.props['aria-label'] === '收起项目甲阶段'));
    await f.click('项目甲'); await f.click('返回项目目录');
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 1);
    assert.equal(f.calls.filter(c => c.name === 'read-project-workbench').length, 2);
    await f.click('刷新目录');
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 2);
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 清单详情出栈重发原生横纵位置，覆盖期间的折叠快照不覆盖用户位置', async () => {
  const f = await fixture();
  try {
    await f.change(n => n.type === 'FilterSelect' && n.props.label === '项目视图', { target: { value: 'list' } });
    const viewport = f.nodes().find(n => n.type === 'ScrollViewport');
    await f.dispatch(viewport, 'onViewportChange', [{ sequence: 1, reason: 'scroll', clientWidth: 800, clientHeight: 400, scrollWidth: 1200, scrollHeight: 2000, scrollLeft: 120, scrollTop: 280, appliedRequestId: viewport.props.request.id }]); await f.settle();
    await f.click('项目甲');
    const covered = f.allNodes().find(n => n.id === viewport.id);
    await f.dispatch(covered, 'onViewportChange', [{ sequence: 2, reason: 'resize', clientWidth: 0, clientHeight: 0, scrollWidth: 0, scrollHeight: 0, scrollLeft: 0, scrollTop: 0, appliedRequestId: viewport.props.request.id }]); await f.settle();
    await f.click('返回项目目录');
    const restored = f.nodes().find(n => n.type === 'ScrollViewport');
    assert.equal(restored.id, viewport.id);
    assert.ok(restored.props.request.id > viewport.props.request.id);
    assert.equal(restored.props.request.left, 120);
    assert.equal(restored.props.request.top, 280);
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 1);
    assert.equal(f.host.filter(h => h.operation === 'navigate').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 项目深链直接读取详情，首次返回才创建目录，之后原位返回', async () => {
  const f = await fixture({ initialParams: { projectId: 'p1', tab: 'tasks', stage: 's1' } });
  try {
    assert.ok(f.text().includes('编写诊断'));
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 0);
    await f.click('返回项目目录');
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 1);
    const viewport = f.nodes().find(n => n.type === 'ScrollViewport');
    await f.click('项目乙'); await f.click('返回项目目录');
    assert.equal(f.nodes().find(n => n.type === 'ScrollViewport').id, viewport.id);
    assert.equal(f.calls.filter(c => c.name === 'read-project-directory').length, 1);
    assert.equal(f.host.filter(h => h.operation === 'navigate').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-003 详情重绘后在途键盘回调仍可关闭当前来源，不向Host抛过期事件', async () => {
  const f = await fixture();
  try {
    await f.click('项目甲');
    const previous = f.nodes().find(n => n.type === 'main' && n.props.className?.includes('pw-detail') && n.props.onKeyDown);
    assert.ok(previous);
    await f.section('tasks');
    await f.click('编写诊断');
    assert.ok(f.text().includes('任务资源计划工时'));
    await f.guest.dispatch('view', previous.props.onKeyDown.callbackId, [{ key: 'Escape' }]);
    await f.settle();
    assert.equal(f.nodes().some(n => n.props['aria-label'] === '来源回查'), false);
    assert.ok(f.text().includes('编写诊断'));
    assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('FIT-PW-004 项目只保留一个分析师，同会话接收经营调查并保留项目引用',async()=>{
 const f=await fixture({initialParams:{projectId:'p1',ai:'1',aiQuestion:'核对这个项目的毛利及原因'}});try{
 assert.equal(f.nodes().filter(n=>n.type==='button'&&f.nodeText(n)==='经营分析').length,0);
 const root=f.nodes().find(n=>n.type==='ConversationRoot');assert.equal(root.props.agentId,'project-assistant');
 const prepared=await f.guest.dispatch('view',root.props.onPrepareTurn.callbackId,[{text:'继续核对',references:[{id:'operating-analysis-request',type:'operating-analysis',label:'范围',value:{view:'profit',projectId:'p1'}}]}],'unified-prepare');assert.equal(prepared.context.projectId,'p1');assert.equal(prepared.references[0].snapshot.projectId,'p1');
 await f.guest.dispatch('view',root.props.onToolCall.callbackId,[{eventId:'done',conversationId:'c',turnId:'t',executionId:'x',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'项目经营'},phase:'succeeded',result:{type:'operating-diagnosis-v1',projectId:'p1',receipt:'r',phase:'complete'}}]);await f.settle();
 const messages=f.allNodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',messages.props.onToolViews.callbackId,[[{messageId:'m',toolCallId:'tc',tool:{kind:'app',key:'investigate-operating',name:'项目经营'},result:{type:'operating-diagnosis-v1',projectId:'p1',receipt:'r',phase:'complete',lens:'profit',scope:'项目甲',asOfDate:'2026-10-19',projectCount:1,metrics:[],candidates:[{id:'loss:p1',theme:'loss',kind:'project',objectId:'p1',name:'项目甲',fact:'报表毛利-100',question:'核对原因',value:-100}],sources:[],findings:[{candidateId:'loss:p1',name:'项目甲',fact:'报表毛利-100',question:'核对原因',supportTest:'有项目原文',refuteTest:'有相反原文',verdict:'unresolved',claim:'原因尚待核实。',quotes:[],counterQuotes:[],limit:'缺少互斥归集明细',nextAction:'核对项目执行资料'}],checks:[],nextAction:'完成'},turnContext:{projectId:'p1'},references:[],readOnly:false}]]);await f.settle();assert.ok(f.text().includes('原因尚待核实。'));assert.equal(f.nodes().filter(n=>n.type==='ConversationRoot').length,1);
 }finally{f.guest.unmount('view');}
});

test('FIT-PW-004 从经营概览进入项目只预填问题，不自动发问；运行中不展示中间自述',async()=>{
 const question='追查：核对这个项目的亏损依据。',f=await fixture({initialParams:{projectId:'p1',ai:'1',aiQuestion:question}});try{
  let root=f.nodes().find(n=>n.type==='ConversationRoot');assert.ok(root);await f.dispatch(root,'onState',[{conversationId:'project-one',status:'idle',canSend:true,readOnly:false}]);await f.settle();
  assert.ok(f.host.some(c=>c.operation==='conversation'&&c.input.operation==='setText'&&c.input.payload.text===question));assert.equal(f.host.some(c=>c.operation==='conversation'&&c.input.operation==='send'),false);
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.dispatch(root,'onState',[{conversationId:'project-one',status:'running',canSend:false,readOnly:false}]);await f.settle();root=f.nodes().find(n=>n.type==='ConversationRoot');await f.dispatch(root,'onTurnStarted',[{eventId:'s',conversationId:'project-one',turnId:'t',executionId:'x'}]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='ConversationMessages'),false);assert.ok(f.allNodes().some(n=>n.type==='ConversationMessages'));assert.ok(f.text().includes('正在准备本次分析'));
  root=f.nodes().find(n=>n.type==='ConversationRoot');await f.dispatch(root,'onTurnFinished',[{eventId:'f',conversationId:'project-one',turnId:'t',executionId:'x',status:'cancelled'}]);await f.settle();await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onState',[{conversationId:'project-one',status:'idle',canSend:true,readOnly:false}]);await f.settle();assert.ok(f.text().includes('分析已停止'));await f.click('查看对话过程');assert.ok(f.nodes().some(n=>n.type==='ConversationMessages'));
 }finally{f.guest.unmount('view');}
});

test('FIT-PW-004 窄屏进入AI即看到分析工作区，收起回到项目且不重读ERP',async()=>{
 const f=await fixture({initialParams:{projectId:'p1',ai:'1'}});try{
  const root=f.nodes().find(n=>n.type==='ConversationRoot'),calls=f.calls.length,viewport=f.nodes().find(n=>n.type==='ScrollViewport'&&n.props.label==='项目与分析工作区');assert.ok(viewport);
  await f.dispatch(viewport,'onViewportChange',[{clientWidth:390,clientHeight:844,scrollLeft:0,scrollTop:0,scrollWidth:390,scrollHeight:844,sequence:1,reason:'resize',appliedRequestId:null}]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='项目详情'),false);assert.ok(f.nodes().some(n=>n.type==='ConversationComposer'));assert.equal(f.nodes().find(n=>n.type==='ConversationRoot').id,root.id);
  const close=f.nodes().find(n=>n.type==='Button'&&n.props.label==='收起问智客');assert.ok(close);await f.dispatch(close,'onClick',[]);await f.settle();assert.ok(f.text().includes('交付路径'));assert.equal(f.calls.length,calls);
 }finally{f.guest.unmount('view');}
});


test('P0-PD-001 项目详情复用经营缓存，真实进度独立于阶段完成数，阶段切换不裁剪金额', async () => {
  const f = await fixture({ manyStages: true });
  const scope = () => selectedStage(f);
  try {
    await f.click('项目甲');
    assert.equal(scope(), 'all');
    assert.ok(f.text().includes('68.5%')); assert.ok(f.text().includes('100.00')); assert.ok(f.text().includes('12.30')); assert.ok(f.text().includes('0.00'));
    const reads = f.calls.length;
    await f.click('启动准备'); assert.equal(scope(), 'p1-prep');
    assert.ok(f.text().includes('100.00')); assert.ok(f.text().includes('12.30')); assert.equal(f.calls.length, reads);
    await f.click('查看整个项目'); assert.equal(scope(), 'all');
    await f.section('finance'); assert.ok(f.text().includes('12.30'));
    await f.click('返回项目目录'); await f.click('项目乙');
    assert.ok(f.text().includes('0%')); assert.ok(f.text().includes('-32.00')); assert.equal(f.text().includes('100.00'), false);
    assert.equal(f.calls.some(c => c.name === 'refresh-operating-economics'), false);
    assert.ok(f.erp.calls.every(c => c.path === '/v2/list')); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('P0-PD-001 缓存编号不一致不显示旧金额，迟到的甲项目缓存不覆盖乙项目', async () => {
  const cache = { status: 'ready', epoch: 'e1', currencyCode: 'CNY', capturedAt: null, expiresAt: null, completed: 1, total: 1, items: [{ id: 'p1', code: 'OLD', progressRate: 0.99, income: 99999999, cost: 0, grossProfit: 88888888 }] };
  const mismatch = await fixture({ economicsValue: cache, initialParams: { projectId: 'p1' } });
  try { assert.equal(mismatch.text().includes('10,000.00'), false); assert.equal(mismatch.text().includes('99%'), false); assert.equal(mismatch.nodes().find(n => n.props.role === 'progressbar').props['aria-valuenow'], undefined); assert.deepEqual(mismatch.errors, []); }
  finally { mismatch.guest.unmount('view'); }
  const f = await fixture({ deferEconomics: true });
  try {
    await f.click('项目甲'); await f.click('返回项目目录'); await f.click('项目乙');
    assert.ok(f.text().includes('-32.00')); f.releaseEconomics(); await f.settle();
    assert.ok(f.text().includes('-32.00')); assert.equal(f.text().includes('100.00'), false);
    assert.equal(f.calls.some(c => c.name === 'refresh-operating-economics'), false); assert.deepEqual(f.errors, []);
  } finally { f.guest.unmount('view'); }
});

test('P0-PD-003 单页明细懒加载，收起重开保留收支结果与任务筛选', async () => {
 const f = await fixture({ manyTasks: true });
 try {
  await f.click('项目甲');
  assert.equal(f.calls.filter(c => c.name === 'read-project-finance').length, 0);
  assert.equal(f.nodes().some(n => n.type === 'button' && f.nodeText(n).trim() === '工时与收支'), false);
  await f.section('tasks'); await f.click('下页任务'); assert.ok(f.text().includes('任务第21项'));
  await f.click('收起任务明细'); assert.equal(f.text().includes('任务第21项'), false);
  await f.section('tasks'); assert.ok(f.text().includes('任务第21项'));
  await f.section('finance'); const reads = f.calls.filter(c => c.name === 'read-project-finance').length; assert.equal(reads,1);
  await f.click('收起收支明细'); await f.section('finance');
  assert.equal(f.calls.filter(c => c.name === 'read-project-finance').length, reads);
  assert.deepEqual(f.errors, []);
 } finally { f.guest.unmount('view'); }
});

test('历史项目两轮判断原位恢复，保留原始时间和依据，不混入其他项目或执行工具',async()=>{
 const f=await fixture({initialParams:{projectId:'p1',ai:'1'}});try{
  let root=f.nodes().find(n=>n.type==='ConversationRoot');await f.dispatch(root,'onState',[{conversationId:'project-history',status:'idle',readOnly:true,canSend:false}]);await f.settle();
  const count=f.calls.length,host=f.host.length;
  const views=[1,2].map(i=>({messageId:'old-message-'+i,toolCallId:'old-call-'+i,tool:{kind:'app',key:'investigate-operating',name:'历史分析'},readOnly:true,turnContext:{projectId:'p1'},references:[],result:{type:'operating-diagnosis-v1',phase:'brief',receipt:'original-'+i,projectId:'p1',scope:'项目甲当时范围',asOfDate:`2026-10-0${i}`,capturedAt:`2026-10-0${i}T08:00:00Z`,projectCount:1,summary:`项目第${i}轮原始结论`,observations:[],candidates:[],findings:[],sources:[],metrics:[],checks:['原口径'],nextAction:'核对'}}));
  const messages=f.nodes().find(n=>n.type==='ConversationMessages');await f.dispatch(messages,'onToolViews',[views]);await f.settle();
  assert.ok(f.text().includes('项目第1轮原始结论'));assert.ok(f.text().includes('项目第2轮原始结论'));assert.ok(f.text().includes('2026-10-01'));assert.ok(f.text().includes('2026-10-02'));
  assert.equal(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='项目判断阅读区'),false);
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onState',[{conversationId:'project-history',status:'idle',readOnly:false,canSend:true}]);await f.settle();
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationMessages'),'onToolViews',[views.map(v=>({...v,readOnly:false}))]);await f.settle();
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onPrepareTurn',[{text:'解释两轮判断',references:[]}]);await f.settle();
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onTurnFinished',[{conversationId:'project-history',turnId:'follow',executionId:'follow',eventId:'follow-done',status:'completed'}]);await f.settle();
  assert.ok(f.text().includes('项目第1轮原始结论'));assert.ok(f.text().includes('项目第2轮原始结论'));
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onPrepareTurn',[{text:'再解释',references:[]}]);await f.settle();
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationRoot'),'onTurnFinished',[{conversationId:'project-history',turnId:'failed',executionId:'failed',eventId:'failed-done',status:'failed'}]);await f.settle();
  await f.click('查看对话过程');assert.ok(f.text().includes('项目第1轮原始结论'));assert.ok(f.text().includes('项目第2轮原始结论'));
  await f.dispatch(f.nodes().find(n=>n.type==='ConversationMessages'),'onToolViews',[[{...views[0],result:{...views[0].result,projectId:'p2',summary:'其他项目不应出现'}}]]);await f.settle();assert.equal(f.text().includes('其他项目不应出现'),false);
  const emit=async(prop,args)=>{const n=f.nodes().find(n=>n.type==='ConversationRoot');await f.guest.dispatch('view',n.props[prop].callbackId,args);await f.settle();};
  await emit('onState',[{conversationId:'project-history',status:'idle',readOnly:false,canSend:true}]);
  await emit('onPrepareTurn',[{text:'一次新的判断',references:[]}]);
  await emit('onToolCall',[{eventId:'live-again',conversationId:'project-history',turnId:'live',executionId:'live',toolCallId:'live',tool:views[0].tool,phase:'succeeded',result:{...views[0].result,receipt:'live-receipt'}}]);
  let slot=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',slot.props.onToolViews.callbackId,[[{...views[0],readOnly:false,result:{...views[0].result,receipt:'live-receipt'}}]]);await f.settle();
  assert.ok(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='项目判断阅读区'));
  await emit('onState',[{conversationId:'another-history',status:'idle',readOnly:true,canSend:false}]);
  await emit('onState',[{conversationId:'project-history',status:'idle',readOnly:true,canSend:false}]);
  slot=f.nodes().find(n=>n.type==='ConversationMessages');await f.guest.dispatch('view',slot.props.onToolViews.callbackId,[views]);await f.settle();
  assert.equal(f.nodes().some(n=>n.type==='ScrollViewport'&&n.props.label==='项目判断阅读区'),false);
  assert.equal(f.calls.length,count);assert.equal(f.host.length,host);
 }finally{f.guest.unmount('view');}
});


test('项目任务长表启用虚拟滚动，筛成短表后自然收缩且不重读ERP',async()=>{
 const f=await fixture({manyTasks:true,initialParams:{projectId:'p1'}});
 try{
  await f.section('tasks');
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.tableId==='project-tasks').props.virtualized,true);
  const calls=f.calls.length;
  await f.dispatch(f.nodes().find(n=>n.type==='input'&&n.props['aria-label']==='筛选项目任务'),'onInput',[{currentTarget:{value:'任务第41项'}}]);await f.settle();
  assert.equal(f.nodes().find(n=>n.type==='DataTable'&&n.props.tableId==='project-tasks').props.virtualized,false);
  assert.equal(f.calls.length,calls);
 }finally{f.guest.unmount('view');}
});
