import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { projectService, fixture as erpFixture } from './helpers/project-workbench-fixture.mjs';

const code = await build({ entryPoints: ['src/app/pages/project-workbench/page.tsx'], bundle: true, write: false, platform: 'browser', format: 'cjs', external: ['react', '@77-zhike/app-sdk/*'], jsx: 'transform', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, plugins: [{ name: 'app-ports', setup(p) {
  p.onResolve({ filter: /\.server$/ }, a => ({ path: a.path.split('/').at(-1).replace('.server', ''), namespace: 'server' }));
  p.onLoad({ filter: /.*/, namespace: 'server' }, a => ({ contents: `import { invokeServerFunction } from '@77-zhike/app-sdk/runtime'; export default (...args)=>invokeServerFunction('server/functions/${a.path}',args);` }));
  p.onResolve({ filter: /\.css\?inline$/ }, a => ({ path: resolve(a.resolveDir, a.path.slice(0, -7)), namespace: 'css' }));
  p.onLoad({ filter: /.*/, namespace: 'css' }, async a => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }));
} }] });
const services = Object.fromEntries(await Promise.all(['read-project-directory', 'read-project-workbench', 'read-project-finance', 'prepare-project-discussion'].map(async name => [name, (await projectService(`src/server/functions/${name}.server.ts`)).default])));
const tool = await projectService('src/server/project-workbench/assistant.ts');
async function fixture() {
  const erp = erpFixture(); let tree = emptyTree(), seq = 0, answer = false;
  const initialized = new Set(), requests = [], errors = [], host = [];
  const guest = createGuestRuntime(modules => {
    const m = { exports: {} }; new Function('require', 'module', 'exports', code.outputFiles[0].text)(name => modules[name], m, m.exports);
    return { extensions: { page: { type: 'page', name: '项目工作台', variant: 'full', Page: m.exports.ProjectWorkbenchPage } } };
  }, message => {
    if (message.type === 'ui_patch') tree = applyTreePatch(tree, message.patch);
    if (message.type === 'extension_error' || message.type === 'runtime_error') errors.push(message);
  }, {
    invokeServerFunction(entry, args) { return services[entry.split('/').at(-1)](...args); },
    async invokeHost(operation, input) {
      host.push({ operation, input });
      if (operation === 'confirm') return answer;
      if (operation === 'conversation' && input.operation === 'send') {
        await submit(input.payload.text, input.payload.references ?? [], input.bindingId);
      }
      return null;
    },
  });
  const nodes = () => Object.values(tree.nodes), text = n => n ? n.type === 'TextValue' ? n.props.text : n.children.map(id => text(tree.nodes[id])).join('') : '';
  const dispatch = (n, event, args = []) => { assert.ok(n?.props[event]?.callbackId, `${event} callback`); return guest.dispatch('view', n.props[event].callbackId, args, `event-${seq++}`); };
  const settle = async () => {
    await new Promise(r => setTimeout(r, 8));
    for (const n of nodes().filter(n => n.type === 'ConversationRoot')) if (!initialized.has(n.props.bindingId)) {
      initialized.add(n.props.bindingId);
      await dispatch(n, 'onState', [{ conversationId: n.props.scenario, canSend: true, status: 'idle', readOnly: false }]);
    }
    await new Promise(r => setTimeout(r, 4));
    // 引用加入经过真实Guest effect和异步Host往返；全量并行运行时等待事件队列排空。
    for (let i = 0; i < 25; i++) await new Promise(r => setImmediate(r));
  };
  const button = label => nodes().find(n => ['button', 'Button'].includes(n.type) && (n.props['aria-label'] === label || n.props.label === label || text(n) === label));
  const click = async label => { const n = button(label); assert.ok(n, label); assert.notEqual(n.props.disabled, true, label); await dispatch(n, 'onClick'); await settle(); };
  const change = async (label, value) => { const n = nodes().find(n => n.type === 'input' && n.props['aria-label'] === label); assert.ok(n, label); await dispatch(n, 'onInput', [{ currentTarget: { value } }]); await settle(); };
  // Composer由Host拥有；从同一公开prepareTurn回调进入真实Guest，保留本轮资料准备逻辑。
  const submit = async (text, references = [], bindingId) => {
    const root = nodes().find(n => n.type === 'ConversationRoot' && (!bindingId || n.props.bindingId === bindingId));
    assert.ok(root);
    const prepared = await dispatch(root, 'onPrepareTurn', [{ text, references }]);
    requests.push({ text, ...prepared });
    await settle();
  };
  const prepare = async () => { const root = nodes().find(n => n.type === 'ConversationRoot'); return (await dispatch(root, 'onPrepareTurn', [{ text: '起草', references: [] }])).context; };
  const result = async (candidate, key = 'analyze-project', readOnly = false) => {
    const n = nodes().find(n => n.type === 'ConversationMessages');
    await dispatch(n, 'onToolViews', [[{ messageId: 'm1', toolCallId: `call-${seq}`, tool: { kind: 'app', key, name: '分析项目进展与投入' }, result: candidate, turnContext: {}, references: [], readOnly }]]);
    await settle();
  };
  const expandEvidence = async result => { if (result.presentation === 'evidence') await click(`展开${({progress:'近期项目记录',delays:'原计划逾期事项',effort:'计划与生效工时'})[result.view]}依据`); };
  guest.mount('view', 'page', { params: {} }); await settle(); await click('项目甲'); await settle();
  const state = async (conversationId, readOnly = false) => {
    await dispatch(nodes().find(n => n.type === 'ConversationRoot'), 'onState', [{ conversationId, canSend: !readOnly, status: 'idle', readOnly }]);
    await settle();
  };
  return { guest, nodes, button, click, change, prepare, result, expandEvidence, settle, state, submit, requests, errors, erp, host, retainClick(label) { const n = button(label); assert.ok(n, label); return async () => { await dispatch(n, 'onClick'); await settle(); }; }, text: () => tree.roots.map(id => text(tree.nodes[id])).join(''), confirm(value) { answer = value; }, dispose() { guest.unmount('view'); } };
}

test('FIT-PWAI-005 恢复已有会话不在输入区重复提供首次提问操作', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const binding = f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId;
    await f.state('existing-project-conversation');
    assert.equal(f.button('工时主要花在哪里？'), undefined);
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, binding);
    assert.equal(f.requests.length, 0);
    await f.state('old-version-project-conversation', true);
    assert.equal(f.button('工时主要花在哪里？'), undefined);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 普通分析先保留文字阅读空间，展开依据不发送不重查且保留会话', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', view: 'effort' });
    await f.result(r);
    const binding = f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId;
    const calls = f.erp.calls.length;
    assert.equal(f.nodes().some(n => n.type === 'Chart' || n.type === 'MetricReadout'), false);
    await f.click('展开计划与生效工时依据');
    assert.ok(f.nodes().some(n => n.type === 'Chart'));
    await f.click('收起分析依据');
    assert.equal(f.nodes().some(n => n.type === 'Chart'), false);
    assert.equal(f.erp.calls.length, calls);
    assert.equal(f.requests.length, 0);
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, binding);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 正式Page→Guest对话→服务端指标与图形→原地核对→继续追问', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    await f.submit('工时主要花在哪里？');
    assert.equal(f.requests.length, 1);
    assert.equal(f.requests[0].context.projectId, 'p1');
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', stage: 'all', period: 'all', view: 'effort' });
    await f.result(r); await f.expandEvidence(r);
    const chart = f.nodes().find(n => n.type === 'Chart');
    assert.ok(chart); assert.deepEqual(chart.props.data.series.map(s => s.values), [[24], [28]]);
    assert.deepEqual(f.nodes().filter(n => n.type === 'MetricReadout').map(n => n.props.value), ['24', '28', '4']);
    const binding = f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId;
    await f.click('查看诊断依据');
    assert.ok(f.nodes().some(n => n.props['aria-label'] === '分析依据原文'));
    await f.click('收起依据');
    await f.click('拆到任务');
    assert.equal(f.requests.at(-1).references[0].snapshot.level, 'task');
    assert.equal(f.requests.at(-1).references[0].snapshot.projectId, 'p1');
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, binding);
    assert.ok(f.erp.calls.every(x => x.path === '/erx/api/v1/graphql')); assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 收起再开不卸载会话；追问可以使用不同于页面的合法阶段', async () => {
  const f = await fixture();
  try {
    await f.click('问智客'); const root = f.nodes().find(n => n.type === 'ConversationRoot');
    await f.click('收起问智客'); await f.click('问智客');
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, root.props.bindingId);
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', stage: 's1', view: 'effort' });
    await f.result(r); await f.expandEvidence(r); assert.ok(f.nodes().some(n => n.type === 'Chart'));
    const context = await f.prepare(); assert.equal(context.projectId, 'p1');
    assert.equal(Object.hasOwn(context, 'draft'), false); assert.equal(Object.hasOwn(context, 'kind'), false);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 同项目展开明细与来源往返不触发宿主重挂载，会话与引用持续', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const binding = f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId;
    const navigations = f.host.filter(h => h.operation === 'navigate').length;
    await f.click('展开任务明细'); await f.click('编写诊断');
    assert.ok(f.nodes().some(n => n.props['aria-label'] === '来源回查'));
    await f.click('就此问智客');
    assert.equal(f.host.filter(h => h.operation === 'conversation' && h.input.operation === 'addReference').at(-1).input.payload.value.sourceId, 'task:t1');
    await f.click('展开汇报与成果'); await f.click('收起任务明细');
    await f.click('收起问智客'); await f.click('问智客');
    assert.equal(f.host.filter(h => h.operation === 'navigate').length, navigations);
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, binding);
    assert.equal(f.requests.length, 0); assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 AI依据可显式打开项目内对应记录，保留会话且不发送新问题', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const binding = f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId;
    await f.result(await tool.analyzeAssistantProject({ projectId: 'p1', stage: 's1', view: 'effort' }));
    await f.click('展开计划与生效工时依据');
    await f.click('查看诊断依据'); await f.click('在项目中查看');
    assert.ok(f.nodes().some(n => n.props['aria-label'] === '来源回查'));
    await f.click('返回项目审阅');
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, binding);
    assert.equal(f.requests.length, 0); assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 同项目重绘后仍接收已在途状态，保留宿主输入与停止所在的Composer', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const root = f.nodes().find(n => n.type === 'ConversationRoot');
    await f.click('展开任务明细');
    const current = f.nodes().find(n => n.type === 'ConversationRoot');
    await f.guest.dispatch('view', root.props.onState.callbackId, [{ conversationId: current.props.scenario, canSend: false, status: 'running', readOnly: false }], 'running-state');
    await f.settle();
    // 停止由Host Composer管理，App不再单独渲染第二个停止按钮。
    assert.ok(f.nodes().some(n => n.type === 'ConversationComposer'));
    assert.equal(f.nodes().some(n => n.type === 'ConversationStopButton'), false);
    await f.guest.dispatch('view', f.nodes().find(n => n.type === 'ConversationRoot').props.onState.callbackId, [{ conversationId: current.props.scenario, canSend: true, status: 'idle', readOnly: false }], 'idle-state');
    await f.settle(); assert.equal(f.nodes().some(n => n.type === 'ConversationStopButton'), false);
    assert.equal(f.nodes().find(n => n.type === 'ConversationRoot').props.bindingId, root.props.bindingId);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 错项目结果明确拒绝；只读历史保留来源但不能发起追问', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', view: 'effort' });
    await f.result({ ...r, projectId: 'p2' });
    assert.equal(f.nodes().some(n => n.type === 'Chart'), false);
    assert.ok(f.nodes().some(n => n.props.role === 'status'));
    await f.result(r, 'analyze-project', true); await f.expandEvidence(r);
    assert.equal(f.button('拆到任务').props.disabled, true);
    assert.notEqual(f.button('查看诊断依据').props.disabled, true);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 添加资料只更新真实Composer引用，不自动向模型发送', async () => {
  const f = await fixture();
  try {
    await f.click('问智客'); await f.click('添加资料');
    await f.change('搜索项目资料', '编写'); await f.click('引用编写诊断');
    const action = f.host.find(x => x.operation === 'conversation' && x.input.operation === 'addReference');
    assert.equal(action.input.payload.value.sourceId, 'task:t1');
    assert.equal(action.input.payload.value.projectId, 'p1');
    assert.equal(f.requests.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 结果表图切换只改变已读结果展示，追问保留旧范围', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', stage: 's1', view: 'effort', level: 'task', ownerId: 'u1' });
    await f.result(r); await f.expandEvidence(r); const before = f.requests.length;
    await f.click('表格'); assert.equal(f.nodes().some(n => n.type === 'Chart'), false);
    await f.click('图表'); assert.ok(f.nodes().some(n => n.type === 'Chart'));
    assert.equal(f.requests.length, before);
    await f.click('按负责人看看');
    const request = f.requests.at(-1).references[0].snapshot;
    assert.equal(request.projectId, 'p1'); assert.equal(request.stage, 's1');
    assert.equal(request.groupBy, 'owner'); assert.equal(request.view, 'effort');
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 负责人逾期汇总展示任务数，不把空日期和空天数作为逾期事实', async () => {
  const f = await fixture();
  try {
    const request = f.erp.port.request;
    f.erp.port.request = async (...args) => {
      const result = await request(...args);
      if (args[1].objectType === 'ProjectSchedule') result.data.list[0].tasks[0].scheduledFinish = '2020-01-01';
      return result;
    };
    await f.click('问智客');
    const r = await tool.analyzeAssistantProject({ projectId: 'p1', stage: 'all', view: 'delays', groupBy: 'owner', presentation: 'table' });
    assert.ok(r.rows.some(row => row.kind === 'owner'));
    await f.result(r); await f.expandEvidence(r);
    assert.ok(f.nodes().some(n => n.type === 'DataTable' && n.props.model.columns.some(c => c.headerName === '逾期任务数')));
    assert.equal(f.text().includes('null天'), false);
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 有逾期但无法按负责人分组时不显示零逾期空态', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    const request = f.erp.port.request;
    f.erp.port.request = async (...args) => {
      const result = await request(...args);
      if (args[1].objectType === 'ProjectSchedule') Object.assign(result.data.list[0].tasks[0], { scheduledFinish: '2020-01-01', assignments: [], assignmentsCount: 0 });
      return result;
    };
    for (const view of ['delays', 'effort']) {
      const result = await tool.analyzeAssistantProject({ projectId: 'p1', stage: 'all', view, groupBy: 'owner' });
      await f.result(result); await f.expandEvidence(result);
      assert.ok(f.text().includes('没有可分组的人员ID'));
      assert.equal(f.text().includes('没有明确逾期的事项'), false);
      assert.equal(f.text().includes('没有匹配的投入明细'), false);
    }
    await f.click('取消分组看任务');
    assert.equal(f.requests.at(-1).references[0].snapshot.groupBy, undefined);
    assert.equal(f.requests.at(-1).references[0].snapshot.view, 'effort');
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 无匹配与全零投入简化展示，保留真实零值的来源回查', async () => {
  const f = await fixture();
  try {
    const request = f.erp.port.request;
    f.erp.port.request = async (...args) => {
      const result = await request(...args);
      if (args[1].objectType === 'Project') for (const project of result.data.list) for (const stage of project.stages ?? []) Object.assign(stage, { planHours: 0, workingHoursEffective: 0 });
      return result;
    };
    await f.click('问智客');
    const zero = await tool.analyzeAssistantProject({ projectId: 'p1', view: 'effort' });
    assert.equal(zero.totalRows, 1); assert.equal(zero.unknownCount, 0);
    for (const result of [zero, await tool.analyzeAssistantProject({ projectId: 'p1', view: 'effort', onlyOverPlan: true })]) {
      await f.result(result); await f.expandEvidence(result);
      assert.equal(f.nodes().some(n => n.type === 'Chart'), false);
      assert.equal(f.nodes().some(n => n.type === 'MetricReadout'), false);
      assert.equal(f.button('图表'), undefined);
      assert.equal(f.button('拆到任务'), undefined);
      if (result.totalRows) {
        await f.click('查看诊断依据');
        assert.ok(f.nodes().some(n => n.props['aria-label'] === '分析依据原文'));
      } else {
        assert.ok(f.button('查看全部投入'));
        const before = f.requests.length;
        await f.click('查看全部投入');
        assert.equal(f.requests.length, before + 1);
        assert.equal(f.requests.at(-1).references[0].snapshot.onlyOverPlan, false);
      }
    }
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-005 全部未知工时不能按全零简化，也不显示空图', async () => {
  const f = await fixture();
  try {
    const request = f.erp.port.request;
    f.erp.port.request = async (...args) => {
      const result = await request(...args);
      if (args[1].objectType === 'Project') for (const project of result.data.list) for (const stage of project.stages ?? []) Object.assign(stage, { planHours: null, workingHoursEffective: null });
      return result;
    };
    await f.click('问智客');
    const result = await tool.analyzeAssistantProject({ projectId: 'p1', view: 'effort' });
    assert.equal(result.unknownCount, 1); assert.ok(result.metrics.every(m => m.value === null));
    await f.result(result); await f.expandEvidence(result);
    assert.equal(f.nodes().some(n => n.type === 'Chart'), false);
    assert.equal(f.nodes().some(n => n.type === 'MetricReadout'), false);
    assert.equal(f.button('图表'), undefined);
    assert.ok(f.text().includes('未提供'));
    await f.click('查看诊断依据');
    assert.ok(f.nodes().some(n => n.props['aria-label'] === '分析依据原文'));
    assert.deepEqual(f.errors, []);
  } finally { f.dispose(); }
});

test('FIT-PWAI-001 经营概况实际读取→Guest依据展示，口径保留且异项目结果不显示', async () => {
  const f = await fixture();
  try {
    await f.click('问智客');
    await f.submit('帮我看看这个项目最近整体怎么样。');
    const value = await tool.readAssistantProject({projectId:'p1',stage:'all',period:'7d',section:'overview'}, 'internal');
    assert.equal(value.section,'overview');
    await f.result(value,'read-project');
    assert.ok(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='项目回答依据'));
    assert.ok(f.text().includes(value.sources.find(s=>s.id==='research:execution').text));
    assert.ok(f.text().includes(value.scopeNotes[0]));
    assert.equal(f.requests.length,1);
    await f.result({...value,projectId:'p2'},'read-project');
    assert.equal(f.nodes().some(n=>n.type==='NativeDOM'&&n.props.label==='项目回答依据'),false);
    assert.ok(f.erp.calls.every(x=>x.path==='/erx/api/v1/graphql'));assert.deepEqual(f.errors,[]);
  } finally { f.dispose(); }
});
