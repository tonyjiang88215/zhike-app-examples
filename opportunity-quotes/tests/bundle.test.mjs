import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { buildFixture } from './helpers/bundle.mjs';
import { loadDomain } from './helpers/domain.mjs';
import { presetQuote, sampleCatalog } from './helpers/catalog.mjs';
import { platformFixture } from './helpers/platform.mjs';
import { formsHost } from './helpers/forms.mjs';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { assertJsonValue } from '../../../integration-app-runtime/src/contracts/index.js';

globalThis.ZHIKE_API_TOKEN = 'fixture-token';
let draftValues = new Map();
globalThis.ZHIKE_APP_KV = { delete: async key => draftValues.delete(key), get: async key => draftValues.get(key) ?? null, set: async (key, value) => { draftValues.set(key, value); } };
const fixture = await buildFixture();
after(fixture.dispose);
const domain = await loadDomain();
const contextData = context => JSON.parse(context.slice(context.indexOf('\n{') + 1));
const contextSummary = context => { const { quote } = contextData(context); return { mode: quote.mode, currency: quote.currency, title: quote.title, initialLineCount: quote.lines.length }; };
const taskIdentity = value => JSON.parse(JSON.stringify(value, (key, item) => key === 'updatedAt' ? undefined : item));
const defaultInput = () => ({ title: '预算报价', currency: 'CNY', validUntil: '2026-11-09', tax: '13', months: '12', volumeMode: 'all', lines: [{ id: 'one', name: '产品', description: '', unit: '件', quantity: '2', price: '100', discount: '0', kind: 'once', included: true }], delivery: '按约交付', warranty: '原厂质保', note: '', internalNote: '仅内部可见', payments: [{ name: '签约', percent: '100' }] });
const invoke = input => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey: fixture.bundle.manifest.serverFunctions.find(item => item.key.endsWith('calculate-quote')).key, args: [input] });
async function expectEventually(view, condition, message) {
  const deadline = Date.now() + 5000;
  do { await view.ready(); if (await condition()) return; } while (Date.now() < deadline);
  assert.fail(`${message}：${view.text()}`);
}
function guestView(options = {}, entry = 'quotation', props = { params: { opportunityId: 'opp_1' } }) {
  const { legacyConversation = false, observeRender, automaticConversationState = true, ...runtimeOptions } = options;
  // 仅模拟旧宿主公开模块边界，不改SDK或Guest实现。
  const createClientApp = legacyConversation ? modules => {
    const ui = modules['@77-zhike/app-sdk/ui'], { useConversation: _unavailable, ...legacyUi } = ui;
    const native = type => ({ children, ...props }) => modules.react.createElement(type, props, children);
    return fixture.modules.client.createClientApp({ ...modules, '@77-zhike/app-sdk/ui': { ...legacyUi, Conversation: { ...ui.Conversation, Root: native('ConversationRoot'), Messages: native('ConversationMessages') } } });
  } : fixture.modules.client.createClientApp;
  let tree = emptyTree(), navigating = false;
  const trees = new Map(), dialogs = new Map(), conversationStates = [], conversationRequests = [], composerInputs = [];
  const initialized = new Set(), pendingReferences = new Map();
  let preparedContext;
  const rebuild = () => { tree = { ...emptyTree(), sequence: [...trees.values()].reduce((n, item) => n + item.sequence, 0), nodes: Object.assign({}, ...[...trees.values()].map(item => item.nodes)), roots: [...trees.values()].flatMap(item => item.roots) }; for (const node of Object.values(tree.nodes)) if (node.type === 'ConversationRoot') conversationStates.push({ id: node.id, scenario: node.props.scenario, context: node.props.context }); };
  const dispatchUI = (callbackId, args, requestId) => { const owner = [...trees].find(([, item]) => Object.values(item.nodes).some(node => Object.values(node.props).some(prop => prop?.callbackId === callbackId))); assert.ok(owner, callbackId); return guest.dispatch(owner[0], callbackId, args, requestId); };
  const faults = [], startupRecovery = [];
  let host, appendCalls = 0, failAppend = 0;
  const guest = createGuestRuntime(createClientApp, message => {
    if (message.type === 'ui_patch') { trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch)); rebuild();
      const text = node => node.type === 'TextValue' ? node.props.text : node.children.map(id => text(tree.nodes[id])).join('');
      if (Object.values(tree.nodes).some(node => node.type === 'button' && !node.props.hidden && text(node) === '重新加载')) startupRecovery.push(tree.sequence);
      observeRender?.(Object.values(tree.nodes));
    }
    if (message.type === 'runtime_error') faults.push(message);
  }, { ...runtimeOptions, invokeHost: async (operation, input, owner) => {
    if (operation === 'conversation') {
      const root = Object.values(tree.nodes).find(node => node.type === 'ConversationRoot' && node.props.bindingId === input.bindingId);
      assert.ok(root, 'controller只调用当前Root');
      if (input.operation === 'setText') composerInputs.push(input.payload);
      else if (input.operation === 'addReference') pendingReferences.set(input.payload.id, input.payload);
      else if (input.operation === 'removeReference') pendingReferences.delete(input.payload.id);
      else if (input.operation === 'send') {
        let prepared;
        try { prepared = await dispatchUI(root.props.onPrepareTurn.callbackId, [{ text: input.payload.text, references: input.payload.references ?? [] }], `prepare-${tree.sequence}`); }
        catch { throw new Error('runtime_callback_failed'); }
        conversationRequests.push({ text: input.payload.text, ...prepared });
      }
      if (['addReference','removeReference'].includes(input.operation) && root.props.onState) await dispatchUI(root.props.onState.callbackId, [{conversationId:root.props.scenario,status:'idle',canSend:true,readOnly:false,references:[...pendingReferences.values()]}], `references-${tree.sequence}`);
      return null;
    }
    if (operation === 'navigate') {
      assert.equal(input.destination.kind, 'app-page');
      assert.ok(fixture.bundle.manifest.frontendExtensions.some(item => item.type === 'page' && item.key === input.destination.pageSlug));
      navigating = true;
      setTimeout(() => { guest.unmount('quote-view'); trees.delete('quote-view'); rebuild(); guest.mount('quote-view', input.destination.pageSlug, { params: input.destination.params ?? {} }); navigating = false; }, 0);
      return null;
    }
    if (operation === 'showDialog') { const id = `view-${input.contentId}`; dialogs.set(input.contentId, id); guest.mountDialog(id, owner.entryKey, input.contentId); return null; }
    if (operation === 'closeDialog') { setTimeout(() => { const id = dialogs.get(input.contentId); if (!id) return; guest.unmount(id); trees.delete(id); dialogs.delete(input.contentId); rebuild(); guest.closeDialog(input.contentId); }, 0); return null; }
    if (operation === 'formArray' && input.action.kind === 'append' && ++appendCalls === failAppend) return { ok: false, code: 'fixture_rejected', message: '本次明细加入失败。' };
    return host.invoke(operation, input, owner);
  } });
  host = formsHost(() => Object.values(tree.nodes), (callbackId, args) => dispatchUI(callbackId, args, `host-${tree.sequence}`));
  guest.mount('quote-view', entry, props);
  const nodes = () => Object.values(tree.nodes);
  const textOf = node => node.type === 'TextValue' ? node.props.text : node.children.map(id => textOf(tree.nodes[id])).join('');
  const ready = async () => {
    await delay(10); await host.flush();
    for (let tries = 0; tries < 100 && (navigating || nodes().some(node => node.type === 'LoadingState') || nodes().some(node => node.type === 'fieldset' && node.props.className === 'workspace-controls' && node.props.disabled === true)); tries++) await delay(10);
    await host.flush();
    for (const root of nodes().filter(node => node.type === 'ConversationRoot' && !initialized.has(node.id + ':' + node.props.bindingId))) {
      initialized.add(root.id + ':' + root.props.bindingId);
      if (automaticConversationState && root.props.onState) await dispatchUI(root.props.onState.callbackId, [{ conversationId: root.props.scenario, status: 'idle', canSend: true, readOnly: false }], `state-${tree.sequence}`);
    }
  };
  const activeNode = node => { let current = nodes().find(parent => parent.children.includes(node.id)); while (current) { if (current.props.hidden && ['quote-comment-editor','quote-selection-actions'].includes(current.props.className)) return false; if (current.type === 'Popover' && !current.props.open) return false; current = nodes().find(parent => parent.children.includes(current.id)); } return true; };
  const click = async label => {
    label = ({ '返回报价单': '报价记录', '恢复编辑': '打开报价' })[label] ?? label;
    const projectEdit = /^编辑 第(\d+)项 (.*)成果$/.exec(label); if (projectEdit) label = `编辑 ${projectEdit[2]}（第${projectEdit[1]}项）`;
    await ready();
    const button = nodes().find(node => activeNode(node) && ['button', 'SubmitButton', 'Button', 'DescriptionListMenuItem', 'Popover'].includes(node.type) && (textOf(node) === label || node.props.label === label || node.props['aria-label'] === label || label.startsWith('编辑 ') && String(node.props['aria-label'] ?? '').startsWith(`${label}（第`)));
    assert.ok(button, label); assert.notEqual(button.props.disabled, true, `${label}: ${tree.roots.map(id => textOf(tree.nodes[id])).join('')}`);
    if (button.type === 'Popover') await dispatchUI(button.props.onOpenChange.callbackId, [true], `open-${tree.sequence}`);
    else if (button.type === 'SubmitButton') await host.submit(button);
    else await dispatchUI((button.props.onClick ?? button.props.onSelect).callbackId, [], `click-${tree.sequence}`);
    await host.flush();
    for (const root of nodes().filter(node => node.type === 'ConversationRoot' && !initialized.has(node.id + ':' + node.props.bindingId))) {
      initialized.add(root.id + ':' + root.props.bindingId);
      if (automaticConversationState && root.props.onState) await dispatchUI(root.props.onState.callbackId, [{ conversationId: root.props.scenario, status: 'idle', canSend: true, readOnly: false }], `state-${tree.sequence}`);
    }
    for (let tries = 0; tries < 100 && (navigating || nodes().some(node => node.type === 'LoadingState') || nodes().some(node => node.type === 'fieldset' && node.props.className === 'workspace-controls' && node.props.disabled === true)); tries++) await delay(10);
    await ready();
    if (label.startsWith('修改') && button.type === 'button') {
      const fieldLabel = label.replace(/^修改/, '编辑');
      for (let tries = 0; tries < 100 && !host.fields().some(control => control.label === fieldLabel); tries++) await ready();
      assert.ok(host.fields().some(control => control.label === fieldLabel), `${fieldLabel}应在编辑动作完成后挂载`);
    }
    // 页面切换后的 effect 可能在首轮 flush 后才开始读取；等到公开的忙碌状态结束。
    await expectEventually({ ready, text: () => tree.roots.map(id => textOf(tree.nodes[id])).join('') },
      () => !nodes().some(node => node.type === 'fieldset' && node.props.className === 'workspace-controls' && node.props.disabled === true), '操作应结束');
  };
  const field = label => host.fields().find(field => field.label === label && activeNode(field.node));
  const change = async (label, value, checked) => {
    await ready(); let control = field(label);
    if (!control) {
      const lineForm = [...host.forms.values()].find(form => form.fields.lines);
      const row = lineForm?.values.lines.find(row => label === `${row.name || '新增明细'}名称` || label === `计入 ${row.name}` || label === `${row.name}说明` || label === `${row.name}单位`);
      if (row) { await click(`编辑 ${row.name || '新增明细'}`); control = field(label); }
    }
    assert.ok(control, label);
    await host.change(control, checked ?? value); await ready();
  };
  const linesReady = async count => {
    for (let tries = 0; tries < 100; tries++) {
      await ready();
      if ([...host.forms.values()].some(form => form.fields.lines && form.values.lines.length === count)) return;
    }
    assert.fail(`目录加入应完成 ${count} 项明细`);
  };
  const checkbox = label => { const control = field(label); return control?.node.type === 'Checkbox' ? { ...control.node, props: { ...control.node.props, checked: control.value } } : undefined; };
  const regionNodes = label => {
    const root = nodes().find(node => (node.type === 'NativeDOM' && node.props.label === label || node.props['aria-label'] === label)), result = [];
    const visit = node => { if (!node) return; result.push(node); node.children.forEach(id => visit(tree.nodes[id])); };
    visit(root); return result;
  };
  const selectChange = async (label, checked, region) => {
    await ready(); const control = host.fields().find(control => control.node.type === 'Checkbox' && control.label === label && (!region || regionNodes(region).some(node => node.id === control.node.id))); assert.ok(control, label); assert.notEqual(control.node.props.disabled, true);
    await host.change(control, checked); await ready();
  };
  const visibleButton = label => {
    const button = nodes().find(node => ['button', 'Button', 'SubmitButton', 'DescriptionListMenuItem'].includes(node.type) && (textOf(node) === label || node.props.label === label || node.props['aria-label'] === label));
    if (!button) return false;
    const visit = (id, hidden = false) => {
      const node = tree.nodes[id], concealed = hidden || !!node.props.hidden || node.props.style?.display === 'none';
      if (id === button.id) return !concealed;
      return node.children.some(child => visit(child, concealed));
    };
    return tree.roots.some(id => visit(id));
  };
  return { viewport: async (label, snapshot) => { await ready(); const node = nodes().find(node => node.type === 'ScrollViewport' && node.props.label === label); assert.ok(node); await dispatchUI(node.props.onViewportChange.callbackId, [snapshot], `viewport-${tree.sequence}`); await ready(); }, submitField: async label => { const control = field(label); assert.ok(control, label); await host.submit(control.node); await ready(); }, pendingReferences, sendComposer: async (text = '请按这些批注处理。') => { const root = nodes().find(node => node.type === 'ConversationRoot'); const prepared = await dispatchUI(root.props.onPrepareTurn.callbackId, [{ text, references: [...pendingReferences.values()] }], `prepare-composer-${tree.sequence}`); conversationRequests.push({ text, ...prepared }); pendingReferences.clear(); await ready(); }, composerInputs, startupRecovery, visibleButton, checkbox, selectChange, regionNodes, regionText: label => regionNodes(label).filter(node => node.type === 'TextValue').map(node => node.props.text).join(''), conversationRequests, prepareTurn: async (references = [...pendingReferences.values()]) => {
    const root = nodes().find(node => node.type === 'ConversationRoot');
    return dispatchUI(root.props.onPrepareTurn.callbackId, [{ text: '核对报价', references }], `prepare-${tree.sequence}`);
  }, dispatch: async (callbackId, args = []) => { await dispatchUI(callbackId, args, `direct-${tree.sequence}`); await ready(); }, conversationStates, buttons: label => nodes().filter(node => node.type === 'button' && textOf(node) === label), conversationEvent: async (name, event) => {
    const root = nodes().find(node => node.type === 'ConversationRoot'); assert.ok(root, 'Conversation.Root 已挂载');
    if (name === 'onTurnStarted' && root.props.onPrepareTurn) preparedContext = (await dispatchUI(root.props.onPrepareTurn.callbackId, [{ text: '填写报价', references: event.references ?? [] }], `prepare-${tree.sequence}`)).context;
    if (name === 'onToolCall' && event.phase === 'succeeded') {
      const messages = nodes().find(node => node.type === 'ConversationMessages');
      if (messages.props.onToolViews) await dispatchUI(messages.props.onToolViews.callbackId, [[{ messageId: event.conversationId, toolCallId: event.toolCallId,
        tool: event.tool, result: event.result, turnContext: preparedContext, references: [], readOnly: event.readOnly ?? false }]], `tools-${tree.sequence}`);
      await delay(10);
    }
    if (name === 'onTurnFinished' && root.props.onState) await dispatchUI(root.props.onState.callbackId, [{ conversationId: event.conversationId, status: 'idle', canSend: true, readOnly: false }], `state-${tree.sequence}`);
    const currentRoot = nodes().find(node => node.type === 'ConversationRoot');
    if (currentRoot.props[name]) await dispatchUI(currentRoot.props[name].callbackId, [event], `conv-${tree.sequence}`);
    await ready();
  }, dialogText: () => [...dialogs.values()].map(id => trees.get(id)?.roots.map(root => textOf(tree.nodes[root])).join('') ?? '').join(''), dialogCount: () => dialogs.size, linesReady, captureClick: label => { const project = /^编辑 第(\d+)项 (.*)成果$/.exec(label); if (project) label = `编辑 ${project[2]}（第${project[1]}项）`; const button = nodes().find(node => ['button', 'Button', 'SubmitButton', 'DescriptionListMenuItem'].includes(node.type) && (textOf(node) === label || node.props.label === label || node.props['aria-label'] === label)); assert.ok(button, label); const callback = (button.props.onClick ?? button.props.onSelect).callbackId; return async () => { await dispatchUI(callback, [], `captured-${tree.sequence}`); await ready(); }; }, failAppendAfter: count => { failAppend = appendCalls + count; }, selectFilter: async (label, value) => { const control = nodes().find(node => ['FilterSelect', 'SearchInput'].includes(node.type) && node.props.label === label); assert.ok(control, label); await dispatchUI(control.props.onValueChange.callbackId, [value], `filter-${tree.sequence}`); await ready(); }, nodes, ready, click, change, field, fields: host.fields, button: label => nodes().find(node => ['button', 'SubmitButton', 'Button', 'DescriptionListMenuItem', 'Popover'].includes(node.type) && (textOf(node) === label || node.props.label === label || node.props['aria-label'] === label)), text: () => tree.roots.map(id => textOf(tree.nodes[id])).join(''), faults, forms: host.forms, confirm: host.confirm, submitLatest: async (label, fieldLabel, value) => { const control = field(fieldLabel); await host.change(control, value, false); const button = nodes().find(node => node.type === 'SubmitButton' && textOf(node) === label); assert.ok(button); await host.submit(button); await ready(); }, dispose: () => { for (const id of dialogs.values()) guest.unmount(id); guest.unmount('quote-view'); } };

}

test('工作区首屏在初始化完成前不提供失败重试，成功后才允许新建', async t => {
  const { view, platform } = await workspaceView(t);
  await expectEventually(view, () => view.button('新建报价')?.props.disabled === false, '首次读取完成后才允许新建');
  assert.deepEqual(view.startupRecovery, [], '没有初始化异常时，首屏任何一帧都不应出现失败重试');
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

for (const fails of [false, true]) test(`初始读取被阻塞时不提前就绪，${fails ? '失败可重试' : '成功可新建'}`, async t => {
  let entered, release, returned = false, first = true;
  const started = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const opening = workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'records' }, false, async request => {
    if (request.action !== 'listOpportunity' || !first) return;
    first = false; entered(); await gate;
    if (fails) throw new Error('fixture_initial_read_failed');
  }).then(value => { returned = true; return value; });
  try {
    await started;
    // 故意扩大首次RPC等待窗口，让旧的固定10ms就绪判断稳定暴露；不是生产等待或重试。
    await delay(30);
    assert.equal(returned, false, '初始化未完成，测试宿主不得把首屏当成已就绪');
  } finally { release(); await opening; }
  const { view, platform } = await opening;
  assert.equal(view.button('新建报价').props.disabled, fails);
  assert.equal(!!view.button('重新加载'), fails);
  if (fails) {
    assert.ok(view.text().includes('fixture_initial_read_failed')); await view.click('重新加载');
    await expectEventually(view, () => view.button('新建报价')?.props.disabled === false, '重试成功后恢复新建');
    assert.equal(view.button('重新加载'), undefined);
  }
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('真实 SDK Bundle 发现独立页面与报价 Functions，没有安装副作用', () => {
  assert.deepEqual(fixture.bundle.manifest.frontendExtensions.filter(item => item.type === 'page').map(item => item.key).sort(), ['products', 'quotation', 'quote-document-view', 'quote-editor', 'quote-settings', 'quote-version-comparison', 'templates', 'trial'].sort());
  assert.equal(fixture.bundle.manifest.frontendExtensions.find(item => item.type === 'page').showHeader, false);
  assert.ok(fixture.bundle.artifacts.some(artifact => artifact.kind === 'server'));
  assert.equal(fixture.bundle.manifest.lifecycleEvents?.length ?? 0, 0);
});

test('手动新建周期报价不注入产品价格或客户承诺', async t => {
  const { view } = await workspaceView(t);
  assert.equal(view.nodes().some(node => node.props['aria-label'] === 'M2 智能加工主设备数量'), false);
  await start(view, 'recurring', false);
  assert.equal(view.nodes().some(node => node.props['aria-label'] === '设备维护订阅数量'), false);
  assert.equal(view.text().includes('¥89,040.00'), false);
  await view.click('交付条款');
  assert.equal(view.field('交付安排').value, '');
  assert.equal(view.button(saveName(view))?.props.disabled ?? true, true);
});

test('真实 Server artifact 严格重算，不接受客户端合计或身份字段', async () => {
  const input = defaultInput();
  const result = await invoke(input);
  assert.equal(result.snapshot.totals.total, '22600');
  assert.equal('internalNote' in result.publicDocument, false);
  await assert.rejects(() => invoke({ ...input, total: '1' }), /不支持的字段/);
  await assert.rejects(() => invoke({ ...input, actorId: 'someone' }), /不支持的字段/);
});

test('20 行、5 阶段和 12000 字符长条款通过真实 Function artifact 逐字往返', async () => {
  const input = defaultInput();
  input.lines = Array.from({ length: 20 }, (_, i) => ({ ...input.lines[0], id: `line-${i}`, description: `第 ${i} 条产品明细 · 中文与引号 "` }));
  input.payments = Array.from({ length: 5 }, (_, i) => ({ name: `付款 ${i + 1}`, percent: '20' }));
  input.note = '中"\\'.repeat(4000);
  const result = await invoke(input);
  const content = JSON.stringify(result.snapshot);
  assert.equal(domain.readSnapshot(content).input.note, input.note);
  const rawBytes = domain.jsonBytes(result.snapshot);
  const comparisonEnvelopeBytes = domain.jsonBytes({ current: result.snapshot, baseline: result.snapshot });
  assert.ok(rawBytes <= domain.budgets.snapshotBytes);
  assert.ok(comparisonEnvelopeBytes <= domain.budgets.functionBytes);
  assert.ok(domain.jsonBytes(result) <= domain.budgets.functionBytes);
  console.log(JSON.stringify({ sample: '20行5阶段12000字符', rawBytes, comparisonEnvelopeBytes, functionResultBytes: domain.jsonBytes(result), bundleBytes: fixture.bundle.size }));
});

test('48 KiB 精确快照边界与嵌套转义预算分开校验', async () => {
  const input = defaultInput();
  input.note = '\\'.repeat(12000); input.delivery = '\\'.repeat(11000);
  const initial = domain.createSnapshot(input);
  const remaining = domain.budgets.snapshotBytes - domain.jsonBytes(initial);
  input.warranty = 'a'.repeat(new TextEncoder().encode(input.warranty).byteLength + remaining);
  const result = await invoke(input);
  const content = JSON.stringify(result.snapshot);
  assert.equal(domain.jsonBytes(result.snapshot), domain.budgets.snapshotBytes);
  assert.equal(domain.readSnapshot(content).input.note, input.note);
  const compareBytes = domain.jsonBytes({ current: result.snapshot, baseline: result.snapshot });
  assert.ok(compareBytes <= domain.budgets.functionBytes);
  console.log(JSON.stringify({ sample: '48KiB边界', rawBytes: domain.jsonBytes(result.snapshot), comparisonEnvelopeBytes: compareBytes, functionResultBytes: domain.jsonBytes(result) }));
  input.warranty += 'a';
  await assert.rejects(() => invoke(input), /48 KiB/);
});


const rawStorage = (action, payload) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey: fixture.bundle.manifest.serverFunctions.find(item => item.key.endsWith('quote-storage')).key, args: [{ action, ...(payload === undefined ? {} : { payload }) }] });
const dispatch = async (action, payload) => { const result = await rawStorage(action, payload); if (result?.quoteError) throw new Error(result.quoteError); return result; };
async function workspaceView(t, configured = true, maskErrors = false, pageParams = { opportunityId: 'opp_1', intent: 'records' }, legacyConversation = false, beforeInvoke = async () => {}, observeRender, automaticConversationState = true) {
  draftValues = new Map();
  const platform = platformFixture(), original = globalThis.fetch;
  const pendingInvocations = new Set(); let view;
  globalThis.fetch = platform.fetch;
  globalThis.ZHIKE_CURRENT_USER = { workspaceMemberId: 'member_a', displayName: '销售 A' };
  globalThis.ZHIKE_CALLER_CAPABILITY = { requireWorkspaceAdmin: async () => { if (!platform.state.admin) throw new Error('workspace_admin_required'); } };
  t.after(async () => {
    view?.dispose();
    // 卸载后仍在完成的RPC必须排空，不能借下一用例的全局平台/成员执行。
    while (pendingInvocations.size) await Promise.allSettled([...pendingInvocations]);
    globalThis.fetch = original; delete globalThis.ZHIKE_CURRENT_USER; delete globalThis.ZHIKE_CALLER_CAPABILITY;
  });
  if (configured) { await dispatch('initialize'); await dispatch('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: 0 }); await dispatch('saveCompany', { company: { schemaVersion: 1, name: '测试服务企业', address: '', phone: '', email: '' }, expectedRevision: 0 }); }
  view = guestView({ legacyConversation, observeRender, automaticConversationState, invokeServerFunction: (entryKey, args) => {
    const invocation = (async () => { try { assertJsonValue(args, 'runtime_invocation_payload_invalid'); const replacement = await beforeInvoke(args[0]); if (replacement !== undefined) return replacement; return await fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }); } catch (error) { if (maskErrors) throw new Error('应用服务端函数执行失败，请核对当前状态后再操作'); throw error; } })();
    pendingInvocations.add(invocation); void invocation.then(() => pendingInvocations.delete(invocation), () => pendingInvocations.delete(invocation)); return invocation;
  } }, 'quotation', { params: pageParams === null ? {} : { intent: 'records', ...pageParams } });
  await view.ready();
  return { platform, view };
}

const agentTool = (key, input) => fixture.modules.server.dispatchServerInvocation({ kind: 'agent_tool', entryKey: fixture.bundle.manifest.agents.find(agent => agent.key === 'quote-assistant').tools.find(tool => tool.key === key).entry, input });
const readBasis = async view => (await agentTool('read-quote', { scenario: view.nodes().find(node => node.type === 'ConversationRoot').props.scenario })).basis;

test('默认入口与新报价入口一致，有历史需求时不自动恢复或改写原工作', async t => {
  for (const params of [null, { intent: 'new' }]) await t.test(params ? '显式新报价' : '无参数默认入口', async t => {
    const actions = [];
    let seeding, originalDraft, originalPreparation;
    const { view, platform } = await workspaceView(t, true, false, params, false, async request => {
      actions.push(request.action);
      seeding ??= (async () => {
        originalDraft = await dispatch('draftPut', { input: defaultInput(), sourceId: '', opportunityId: '' });
        await delay(5);
        originalPreparation = await dispatch('preparationBegin', { scenario: 'quote:previous-discussion', opportunityId: '' });
      })();
      await seeding;
    }, undefined, false);
    await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '已有历史需求仍展示首页输入');
    await view.conversationEvent('onState', { conversationId: '', status: 'idle', canSend: true, readOnly: false });
    const root = view.nodes().find(node => node.type === 'ConversationRoot');
    const composer = view.nodes().find(node => node.type === 'ConversationComposer');
    assert.notEqual(root.props.scenario, originalPreparation.scenario, '默认进入不能直接续接旧会话');
    assert.equal(composer.props.appearance, 'paper');
    assert.ok(view.regionText('继续最近工作').includes(originalDraft.input.title));
    assert.deepEqual(await dispatch('draftGet'), originalDraft);
    assert.deepEqual(await dispatch('preparationGet'), originalPreparation);
    assert.equal(actions.some(action => ['preparationBegin', 'draftPut', 'taskLeave', 'initialAdopt'].includes(action)), false);
    assert.equal(view.conversationRequests.length, 0);
    assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
  });
});

test('报价首页延迟加载期间不挂载记录页，读取完成后才启用真实需求入口', async t => {
  let released = false;
  const frames = [];
  const { view, platform } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' }, false, async request => {
    if (request.action === 'listOpportunity') { await delay(80); released = true; }
  }, nodes => frames.push({
    released,
    records: nodes.some(node => node.type === 'section' && ['我的报价', '商机报价单'].includes(node.props['aria-label'])),
    loading: nodes.some(node => node.type === 'LoadingState'),
    composer: nodes.some(node => node.type === 'ConversationComposer'),
  }));
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '准备完成后提供真实输入');
  assert.equal(frames.some(frame => frame.records), false, '任何中间帧都不能挂载记录首页');
  assert.ok(frames.some(frame => !frame.released && frame.loading), '慢请求期间应有明确的入口加载状态');
  assert.equal(frames.some(frame => !frame.released && frame.composer), false, '资料读取前不能发送需求或建立准备任务');
  assert.equal(await dispatch('preparationGet'), null);
  assert.equal(await dispatch('draftGet'), null);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(view.faults.length, 0);
});

test('报价首页读取失败保留任务入口，重试重新读取全部资料且不产生报价', async t => {
  for (const action of ['listOpportunity', 'draftGet', 'preparationGet']) await t.test(action, async t => {
    let fail = true;
    const frames = [];
    const { view, platform } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' }, false, async request => {
      if (request.action === action && fail) throw new Error('测试读取暂不可用');
    }, nodes => frames.push(nodes.some(node => node.type === 'section' && ['我的报价', '商机报价单'].includes(node.props['aria-label']))));
    await expectEventually(view, () => !!view.button('重新加载'), '读取错误必须可恢复');
    assert.equal(view.nodes().some(node => node.type === 'ConversationComposer'), false);
    assert.equal(frames.some(Boolean), false, '失败也不能退到记录首页');
    fail = false;
    await view.click('重新加载');
    await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '重试应重新读取资料并启用真实输入');
    assert.equal(frames.some(Boolean), false);
    assert.equal(await dispatch('preparationGet'), null); assert.equal(await dispatch('draftGet'), null);
    assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
  });
});

test('未初始化工作空间在报价入口显式启用，不回退记录首页', async t => {
  const { view, platform } = await workspaceView(t, false, false, { opportunityId: 'opp_1', intent: 'task' });
  await expectEventually(view, () => !!view.button('启用报价功能'), '未初始化时保留显式启用动作');
  assert.equal(view.nodes().some(node => node.type === 'section' && node.props['aria-label'] === '商机报价单'), false);
  await view.click('启用报价功能');
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '显式启用后进入真实需求入口');
  assert.equal(await dispatch('preparationGet'), null); assert.equal(await dispatch('draftGet'), null);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('旧宿主未提供控制器仍能从需求生成并采用首份，保留同一会话且无正式写入', async t => {
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' }, true);
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationRoot'), '旧宿主需求会话应就绪');
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  assert.equal(root.props.bindingId, undefined); assert.equal(await dispatch('draftGet'), null);
  const event = { eventId: 'legacy:1', conversationId: 'legacy', executionId: 'legacy', turnId: 'legacy' };
  await view.conversationEvent('onTurnStarted', event);
  const source = await agentTool('read-quote', { scenario: root.props.scenario });
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const result = await agentTool('suggest-quote', { basis: source.basis, initial: { mode: 'project', currency: 'CNY', patch: { title: '兼容宿主报价', changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2' }] } } });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'legacy-first', tool: { kind: 'app', key: 'suggest-quote', name: '首份' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('客户版预览'); assert.equal(await dispatch('draftGet'), null); await view.click('返回方案审阅');
  await view.click('采用此报价'); await expectEventually(view, () => !!view.button('编辑明细与条件'), '首次采用生成工作报价'); await openEditorFields(view);
  await expectEventually(view, () => view.field(`${item.line.name}数量`)?.value === '2', '旧宿主首份显式采用应完成');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal((await dispatch('draftGet')).input.title, '兼容宿主报价');
  assert.equal(view.button('检查报价遗漏'), undefined);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('首份待采用报价可选文批注并继续生成，未采用不写草稿，旧候选引用不能串入新候选', async t => {
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' });
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationRoot'), '需求会话就绪');
  await view.prepareTurn();
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const event = { eventId: 'initial-annotation', conversationId: 'initial-annotation', executionId: 'initial-annotation', turnId: 'initial-annotation' };
  await view.conversationEvent('onTurnStarted', event);
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const proposal = async quantity => { const fresh = await agentTool('read-quote', { scenario: root.props.scenario }); return agentTool('suggest-quote', { basis: fresh.basis, initial: { mode: 'project', currency: 'CNY', patch: { title: '首份选文修订', changes: [{ action: 'add', catalogItemId: item.line.id, quantity }] } } }); };
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'initial-annotation-1', tool: { kind: 'app', key: 'suggest-quote' }, phase: 'succeeded', result: await proposal('2') });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('查看详情');
  const selection = view.nodes().find(node => node.type === 'TextSelection');
  assert.ok(selection, '首份未采用候选也必须挂载选文修订入口');
  await view.dispatch(selection.props.onSelectionChange.callbackId, [{ text: item.line.name, start: 0, end: item.line.name.length, anchor: 'selection-initial' }]);
  await view.click('请求更改');
  assert.equal(view.pendingReferences.size, 0);
  await view.change(`对第1项 ${item.line.name}的要求`, '数量调整到3，其他保持不变');
  await view.submitField(`对第1项 ${item.line.name}的要求`);
  const refs = view.conversationRequests.at(-1).references.map(({ revision, snapshot, ...reference }) => reference);
  assert.equal(refs.length, 1);
  const prepared = view.conversationRequests.at(-1);
  assert.equal(prepared.context.kind, 'quote-preparation');
  assert.equal(prepared.context.candidate.input.lines[0].quantity, '2');
  assert.equal(prepared.references[0].snapshot.selectedText, item.line.name);
  assert.equal(prepared.references[0].snapshot.comment, '数量调整到3，其他保持不变');
  assert.equal(await dispatch('draftGet'), null);
  await view.conversationEvent('onTurnStarted', { ...event, turnId: 'initial-annotation-2' });
  await view.conversationEvent('onToolCall', { ...event, turnId: 'initial-annotation-2', toolCallId: 'initial-annotation-2', tool: { kind: 'app', key: 'suggest-quote' }, phase: 'succeeded', result: await proposal('3') });
  await view.conversationEvent('onTurnFinished', { ...event, turnId: 'initial-annotation-2', status: 'completed' });
  await assert.rejects(view.prepareTurn(refs), /版本已变化|重新选择/);
  assert.equal(await dispatch('draftGet'), null);
  assert.equal(platform.state.records.length, 0);
  assert.equal(platform.state.files.length, 0);
  await view.click('采用此报价');
  await expectEventually(view, async () => (await dispatch('draftGet'))?.input.lines[0].quantity === '3', '仅显式采用才建立修订后的工作草稿');
  assert.equal(platform.state.records.length, 0, '采用仍不等于正式保存');
});

test('需求入口到首次采用保持真实会话，预览不写草稿且采用后可继续修改', async t => {
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' });
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationRoot'), '需求入口会话应就绪');
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const layout = view.nodes().find(node => node.type === 'SplitLayout'), composer = view.nodes().find(node => node.type === 'ConversationComposer');
  assert.equal(layout.props.resizable, true); assert.equal(layout.props.fillHeight, false);
  assert.equal(layout.props.persistenceKey, 'quote-assistant');
  assert.equal(await dispatch('draftGet'), null);
  const prepared = await view.prepareTurn();
  assert.equal(prepared.context.kind, 'quote-preparation');
  assert.equal(JSON.parse(prepared.context.background.split('\n').at(-1)).state, 'preparing');
  assert.equal(prepared.context.background.includes('"quote":'), false);
  await assert.rejects(view.prepareTurn([{ id: 'old-line', type: 'quote-line', value: { lineId: 'old' } }]), /尚无工作报价/);
  const event = { eventId: 'initial-ui:1', conversationId: 'initial-ui', executionId: 'initial-ui', turnId: 'initial-ui' };
  await view.conversationEvent('onTurnStarted', event);
  const source = await agentTool('read-quote', { scenario: root.props.scenario });
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const result = await agentTool('suggest-quote', { basis: source.basis, questions: ['接口文档是否确认？'], initial: { mode: 'project', currency: 'CNY', patch: { changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2' }] } } });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'initial', tool: { kind: 'app', key: 'suggest-quote', name: '首份候选' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await expectEventually(view, () => view.button('查看详情')?.props.disabled === false, '首份工具卡应按准备依据核对并可进入原审阅区');
  await view.click('查看详情');
  assert.equal(view.nodes().find(node => node.type === 'SplitLayout').props.asideHidden, false);
  await view.click('收起助手');
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id);
  await view.click('打开助手');
  assert.equal(view.nodes().find(node => node.type === 'SplitLayout').props.asideHidden, false);
  assert.equal(view.nodes().find(node => node.type === 'SplitLayout').id, layout.id);
  const queuedAdopt = view.captureClick('采用此报价');
  await view.conversationEvent('onState', { conversationId: event.conversationId, status: 'preparing', canSend: false, readOnly: false });
  assert.equal(view.button('采用此报价').props.disabled, true, 'Host准备发送、尚未派发turnStarted时也不能采用旧候选');
  await queuedAdopt();
  assert.equal(await dispatch('draftGet'), null, '已排队采用也要检查当前发送状态');
  await view.conversationEvent('onState', { conversationId: event.conversationId, status: 'idle', canSend: true, readOnly: false });
  await view.click('客户版预览'); assert.equal(view.dialogCount(), 1);
  assert.ok(view.dialogText().includes(`${item.line.name}报价`), '客户版预览与采用使用同一业务名称');
  assert.ok(view.dialogText().includes('测试服务企业')); assert.ok(view.dialogText().includes('启明制造股份有限公司'));
  assert.equal(await dispatch('draftGet'), null);
  await view.click('返回方案审阅'); await view.click('采用此报价'); await expectEventually(view, () => !!view.button('编辑明细与条件'), '首次采用生成工作报价'); await openEditorFields(view);
  await expectEventually(view, () => view.field(`${item.line.name}数量`)?.value === '2', '首份采用应恢复为可编辑工作报价');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal((await dispatch('draftGet')).input.title, `${item.line.name}报价`, '漏填名称时内容兜底随候选采用到同一工作草稿');
  await view.click('核对并保存');
  await expectEventually(view, () => view.button('交付条款')?.props['aria-pressed'] === true, '核对保存应进入交付条款');
  await view.click('报价明细'); await view.change(`${item.line.name}数量`, '3.');
  assert.equal(view.field(`${item.line.name}数量`).value, '3.');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('结果核对只读保留来源与问题，预览取消不写入，采用后同一会话原位修改', async t => {
  const actions = [];
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' }, false, async request => { actions.push(request.action); });
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), composer = view.nodes().find(node => node.type === 'ConversationComposer');
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const event = { eventId: 'result-review:1', conversationId: 'result-review', executionId: 'result-review', turnId: 'result-review' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view),
    questions: ['请确认验收负责人'], facts: [{ text: '不含培训', source: '客户明确排除培训' }],
    checks: [
      { label: '培训范围', status: 'conflict', detail: '目录标准范围包含培训，本单须排除', source: '目录标准与客户需求' },
      { label: '验收', status: 'pending', detail: '请确认验收负责人', source: '需求未说明' },
      { label: '价格', status: 'pass', detail: '采用目录标准价格', source: '企业目录' },
    ],
    matches: [{ catalogItemId: item.line.id, reason: '接口集成服务', source: '企业目录', uncertainty: '接口清单尚需确认' }],
    initial: { mode: 'project', currency: 'CNY', patch: { title: '结果核对验收', tax: '0', changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2', description: '接口实施，不含培训' }] } },
  });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'result-review-first', tool: { kind: 'app', key: 'suggest-quote', name: '首份' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('查看详情');
  for (const detail of ['目录标准范围包含培训，本单须排除', '请确认验收负责人', '接口清单尚需确认']) assert.ok(view.regionText('需要你确认').includes(detail));
  assert.equal(view.regionText('需要你确认').includes('采用目录标准价格'), false);
  await view.click('生成依据');
  assert.ok(view.regionText('需求来源').includes('客户明确排除培训'));
  assert.ok(view.regionText('目录匹配').includes(item.line.description));
  assert.ok(view.regionText('检查记录').includes('采用目录标准价格'));
  await view.click('返回报价');
  const before = await dispatch('preparationGet');
  await view.click('客户版预览'); assert.equal(view.dialogCount(), 1);
  assert.ok(view.dialogText().includes('接口实施，不含培训'));
  assert.equal(view.dialogText().includes('目录标准范围包含培训，本单须排除'), false, '内部检查不得进入客户件');
  await view.click('返回方案审阅');
  assert.equal(await dispatch('draftGet'), null); assert.deepEqual(await dispatch('preparationGet'), before);
  assert.equal(actions.includes('initialAdopt'), false);
  await view.click('采用此报价');
  await expectEventually(view, async () => (await dispatch('draftGet'))?.input.title === '结果核对验收', '显式采用应完成');
  await view.click('修改报价名称'); await view.change('编辑报价名称', '核对后继续编辑'); await view.click('保存');
  await expectEventually(view, async () => (await dispatch('draftGet'))?.input.title === '核对后继续编辑', '同一结果原位修改应持久化');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('统一入口保留已有草稿，查看示例不改输入，准备失败和取消采用均可恢复', async t => {
  const actions = []; let failPreparation = false;
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1' }, false, async request => {
    actions.push(request.action);
    if (failPreparation && request.action === 'preparationBegin') throw new Error('preparation_unavailable');
  });
  await start(view, 'project', false);
  await view.change('方案名称', '保留的原报价');
  await view.click(view.button('新报价') ? '新报价' : '开始报价');
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '有草稿仍直接提供真实输入');
  const original = await dispatch('draftGet');
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const composer = view.nodes().find(node => node.type === 'ConversationComposer');
  assert.equal(original.input.title, '保留的原报价');
  assert.equal(await dispatch('preparationGet'), null, '打开首页不建立准备或替换旧工作');
  actions.length = 0;
  await view.click('看看怎么描述需求');
  await view.click('收起示例');
  await view.click('看看怎么描述需求');
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id, '展开与收起参考保持同一输入框');
  assert.equal(view.composerInputs.length, 0, '阅读示例不能覆盖、追加或伪造客户需求');
  assert.equal(view.conversationRequests.length, 0, '阅读示例不能自动发送');
  assert.deepEqual(await dispatch('draftGet'), original);
  assert.equal(actions.includes('draftPut') || actions.includes('taskLeave') || actions.includes('initialAdopt'), false);
  failPreparation = true;
  await assert.rejects(() => view.prepareTurn());
  assert.deepEqual(await dispatch('draftGet'), original);
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id);
  failPreparation = false;
  const prepared = await view.prepareTurn();
  assert.equal(prepared.context.kind, 'quote-preparation');
  assert.equal(contextData(prepared.context.background).entryTask, undefined, '查看示例不向模型注入预选任务');
  assert.deepEqual(await dispatch('draftGet'), original, '发送新需求仍保留旧单份草稿');
  const event = { eventId: 'entry:1', conversationId: 'entry', executionId: 'entry', turnId: 'entry' };
  await view.conversationEvent('onTurnStarted', event);
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), initial: { mode: 'project', currency: 'CNY', patch: { title: '新需求的报价', changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2' }] } } });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'entry-initial', tool: { kind: 'app', key: 'suggest-quote', name: '首份候选' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('查看详情');
  view.confirm(false); await view.click('采用此报价');
  assert.deepEqual(await dispatch('draftGet'), original, '取消采用不能替换旧草稿');
  view.confirm(true); await view.click('采用此报价');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.title === '新需求的报价', '确认采用后才替换草稿');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('首轮准备中查看示例不改变真实输入、会话或该轮背景', async t => {
  const { view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'task' });
  await expectEventually(view, () => !!view.button('看看怎么描述需求'), '入口已就绪');
  const composer = view.nodes().find(node => node.type === 'ConversationComposer');
  const queued = view.captureClick('看看怎么描述需求');
  await view.conversationEvent('onState', { conversationId: '', status: 'preparing', canSend: false, readOnly: false });
  await queued();
  await view.click('收起示例');
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer.id);
  assert.equal(view.composerInputs.length, 0); assert.equal(view.conversationRequests.length, 0);
  assert.equal(await dispatch('preparationGet'), null);
});

test('首页最近工作金额来自当前草稿，半输入不显示旧金额且打开后保留原文', async t => {
  for (const partial of [false, true]) await t.test(partial ? '半输入' : '可核价', async t => {
    const input = defaultInput();
    if (partial) input.lines[0].quantity = '3.';
    let seeded = false, before;
    const { view, platform } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'new' }, false, async request => {
      if (request.action !== 'draftGet' || seeded) return;
      seeded = true;
      before = await dispatch('draftPut', { input, sourceId: '', opportunityId: 'opp_1' });
    });
    await expectEventually(view, () => !!view.button('打开报价'), '首页提供最近工作');
    assert.equal(view.regionText('继续最近工作').includes('¥226.00'), !partial);
    assert.deepEqual(await dispatch('draftGet'), before, '读取最近工作不改草稿');
    await view.click('看看怎么描述需求');
    const queuedResume = view.captureClick('打开报价');
    await view.click('收起示例');
    await queuedResume();
    await expectEventually(view, () => view.regionText('当前报价结果').includes(input.title), '参考重绘前已显示的打开动作仍能恢复草稿');
    assert.deepEqual((await dispatch('draftGet')).input, input, '打开报价不归一化未确认的输入');
    assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
  });
});

test('商机新建直接接收需求，不要求先选择计价模式', async t => {
  const { platform, view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'new' });
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '商机新建应直接提供需求输入');
  assert.equal(view.button('开始设备产品报价'), undefined);
  assert.equal(await dispatch('draftGet'), null); assert.equal(await dispatch('preparationGet'), null);
  assert.equal((await view.prepareTurn()).context.kind, 'quote-preparation');
  await view.click('报价记录'); await view.click(view.button('新报价') ? '新报价' : '开始报价');
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '资源返回同一任务入口');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('配套任务打开统一入口不离开，取消发送和准备失败保留两份草稿', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const pair = await agentTool('suggest-quote', { basis: await readBasis(view), companion: { name: '保留的运维', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  const event = { eventId: 'entry-pair:1', conversationId: 'entry-pair', executionId: 'entry-pair', turnId: 'entry-pair' };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'entry-pair', tool: { kind: 'app', key: 'suggest-quote', name: '配套' }, phase: 'succeeded', result: pair });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' }); await view.click('创建配套草稿');
  await expectEventually(view, async () => !!await dispatch('taskGet'), '配套创建异步完成后读取任务');
  const task = await dispatch('taskGet');
  await view.click(view.button('新报价') ? '新报价' : '开始报价');
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationComposer'), '配套任务不阻断需求输入');
  const before = await Promise.all(task.quotes.map(ref => dispatch('draftGet', { scenario: task.scenario, quoteId: ref.id })));
  const beforeTask = await dispatch('taskGet');
  assert.deepEqual(taskIdentity(beforeTask), taskIdentity(task), '导航只暂存输入，不离开或切换配套');
  view.confirm(false); await assert.rejects(() => view.prepareTurn(), /原报价已保留/);
  assert.deepEqual(await dispatch('taskGet'), beforeTask);
  view.confirm(true);
  const originalSet = globalThis.ZHIKE_APP_KV.set;
  globalThis.ZHIKE_APP_KV.set = async (key, value, options) => { if (key.startsWith('quote_preparation_v1:')) throw new Error('preparation_unavailable'); await originalSet(key, value, options); };
  try { await assert.rejects(() => view.prepareTurn(), /preparation_unavailable/); }
  finally { globalThis.ZHIKE_APP_KV.set = originalSet; }
  assert.deepEqual(await dispatch('taskGet'), beforeTask);
  assert.deepEqual(await Promise.all(task.quotes.map(ref => dispatch('draftGet', { scenario: task.scenario, quoteId: ref.id }))), before);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('离开编辑态开始新需求后解除旧编辑锁，准备写失败保留配套任务', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const proposal = await agentTool('suggest-quote', { basis: await readBasis(view), companion: { name: '保留的运维', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  const event = { eventId: 'prepare-pair:1', conversationId: 'prepare-pair', executionId: 'prepare-pair', turnId: 'prepare-pair' };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'prepare-pair-result', tool: { kind: 'app', key: 'suggest-quote', name: '配套' }, phase: 'succeeded', result: proposal });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' }); await view.click('创建配套草稿');
  await expectEventually(view, async () => !!await dispatch('taskGet'), '配套创建异步完成后读取任务');
  const task = await dispatch('taskGet');
  const originalSet = globalThis.ZHIKE_APP_KV.set;
  globalThis.ZHIKE_APP_KV.set = async (key, value, options) => { if (key.startsWith('quote_preparation_v1:')) throw new Error('preparation_unavailable'); await originalSet(key, value, options); };
  try { await assert.rejects(() => dispatch('preparationBegin', { scenario: 'quote:failed-prepare', opportunityId: 'opp_1', previousTaskScenario: task.scenario }), /preparation_unavailable/); }
  finally { globalThis.ZHIKE_APP_KV.set = originalSet; }
  assert.deepEqual(await dispatch('taskGet'), task);
  assert.equal((await dispatch('draftGet', { scenario: task.scenario, quoteId: task.activeId })).conversationScenario, task.scenario);
  await view.click('新报价');
  await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationRoot' && node.props.scenario !== task.scenario), '新需求应进入独立会话');
  assert.deepEqual(taskIdentity(await dispatch('taskGet')), taskIdentity(task), '打开新需求入口仍保留配套，发送时再确认离开');
  assert.equal((await view.prepareTurn()).context.kind, 'quote-preparation', '旧编辑锁必须解除，准备态可继续发送');
  assert.equal(await dispatch('taskGet'), null); assert.equal((await dispatch('preparationGet')).adoption, undefined);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('无草稿准备经真实工具生成首份候选，显式采用才写草稿并支持未知结果重试', async t => {
  const { platform } = await workspaceView(t, true, false, { intent: 'records', opportunityId: 'opp_1' });
  const preparation = await dispatch('preparationBegin', { scenario: 'quote:prepare', opportunityId: 'opp_1' });
  assert.equal(await dispatch('draftGet'), null);
  const source = await agentTool('read-quote', { scenario: preparation.scenario });
  assert.equal(source.state, 'preparing'); assert.ok(source.context.join('').includes('catalog'));
  await agentTool('suggest-quote', { basis: source.basis, questions: ['确认工作量？'] });
  assert.equal(await dispatch('draftGet'), null);
  const item = sampleCatalog().items.find(item => item.mode === 'project');
  const candidate = await agentTool('suggest-quote', { basis: source.basis, initial: { mode: 'project', currency: 'CNY', patch: { changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '2' }] } } });
  assert.equal(await dispatch('draftGet'), null);
  assert.ok(candidate.preparedAt);
  const draft = await dispatch('initialAdopt', { proposal: candidate, operationKey: 'first-adopt' });
  assert.equal(draft.input.mode, 'project'); assert.equal(draft.input.lines[0].quantity, '2');
  assert.equal((await agentTool('read-quote', { scenario: preparation.scenario })).state, 'quoted');
  assert.deepEqual((await dispatch('initialAdopt', { proposal: candidate, operationKey: 'first-adopt' })).input, draft.input);
  await assert.rejects(() => agentTool('suggest-quote', { basis: source.basis, initial: candidate.initial }));
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('首次采用写入成功但响应丢失后按原结果恢复，目录更新不重计价，人工修改不可覆盖', async t => {
  await workspaceView(t, true, false, { intent: 'records' });
  await dispatch('preparationBegin', { scenario: 'quote:retry', opportunityId: '' });
  const source = await agentTool('read-quote', { scenario: 'quote:retry' });
  const item = sampleCatalog().items.find(item => item.mode === 'equipment');
  const candidate = await agentTool('suggest-quote', { basis: source.basis, initial: { mode: 'equipment', currency: 'CNY', patch: { changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '1' }] } } });
  const originalSet = globalThis.ZHIKE_APP_KV.set;
  let lost = false;
  globalThis.ZHIKE_APP_KV.set = async (key, value, options) => { await originalSet(key, value, options); if (!lost && key.startsWith('quote_draft_v1:')) { lost = true; throw new Error('response_lost'); } };
  try { await assert.rejects(() => dispatch('initialAdopt', { proposal: candidate, operationKey: 'retry-first' }), /response_lost/); }
  finally { globalThis.ZHIKE_APP_KV.set = originalSet; }
  const saved = await dispatch('draftGet'), catalog = await dispatch('catalog');
  await dispatch('saveCatalog', { catalog: { ...catalog.catalog, items: catalog.catalog.items.map(row => row.line.id === item.line.id ? { ...row, line: { ...row.line, price: '99999' } } : row) }, expectedRevision: catalog.revision });
  assert.deepEqual(await dispatch('initialAdopt', { proposal: candidate, operationKey: 'retry-first' }), saved);
  const changed = { ...saved.input, title: '人工继续修改' };
  await dispatch('draftPut', { input: changed, sourceId: '', opportunityId: '', conversationScenario: 'quote:retry' });
  await assert.rejects(() => dispatch('initialAdopt', { proposal: candidate, operationKey: 'retry-first' }));
  assert.deepEqual((await dispatch('draftGet')).input, changed);
});

test('首次候选的需求版本和成员越界不能写入草稿', async t => {
  await workspaceView(t, true, false, { intent: 'records' });
  await dispatch('preparationBegin', { scenario: 'quote:prepare', opportunityId: '' });
  const source = await agentTool('read-quote', { scenario: 'quote:prepare' });
  const item = sampleCatalog().items.find(item => item.mode === 'equipment');
  const candidate = await agentTool('suggest-quote', { basis: source.basis, initial: { mode: 'equipment', currency: 'CNY', patch: { changes: [{ action: 'add', catalogItemId: item.line.id, quantity: '1' }] } } });
  globalThis.ZHIKE_CURRENT_USER = { workspaceMemberId: 'member_b', displayName: 'B' };
  await assert.rejects(() => agentTool('read-quote', { scenario: 'quote:prepare' }));
  await assert.rejects(() => dispatch('initialAdopt', { proposal: candidate, operationKey: 'foreign' }));
  globalThis.ZHIKE_CURRENT_USER = { workspaceMemberId: 'member_a', displayName: 'A' };
  await dispatch('preparationAdvance', { scenario: 'quote:prepare' });
  await assert.rejects(() => dispatch('initialAdopt', { proposal: candidate, operationKey: 'stale' }));
  assert.equal(await dispatch('draftGet'), null);
});

test('已显示的工作区视图导航在半输入重绘后仍可继续原讨论', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  await view.click('收起助手'); const openDiscussion = view.captureClick('打开助手');
  const form = [...view.forms.values()].find(form => form.fields.lines), line = form.values.lines[0];
  await view.change(`${line.name}数量`, '2.'); await openDiscussion();
  await expectEventually(view, () => !!view.button('收起助手'), '重新打开应恢复同一助手');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(view.field(`${line.name}数量`).value, '2.');
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('当前配套草稿缺失时明确报错，仍可从任务导航恢复另一份未保存草稿', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const proposal = await agentTool('suggest-quote', { basis: await readBasis(view), companion: { name: '可恢复运维', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  const task = await dispatch('companionCreate', { proposal, operationKey: 'recover-other' });
  view.dispose(); draftValues.delete(`quote_task_draft_v1:member_a:${task.activeId}`);
  const restored = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'trial', { params: {} }); t.after(restored.dispose); await restored.ready();
  assert.ok(restored.text().includes('过期或暂不可用'));
  await restored.click('编辑可恢复运维'); await openEditorFields(restored); assert.equal(restored.field('方案名称').value, '可恢复运维');
  assert.equal(restored.field(`${monthly.line.name}数量`).value, '1');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(restored.faults.length, 0);
});

test('配套创建未知结果重试即使目录更新也回读原结果，不重新计价或重复创建', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const proposal = await agentTool('suggest-quote', { basis: await readBasis(view), companion: { name: '一年运维', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  const request = { proposal, operationKey: 'recover-published' }, task = await dispatch('companionCreate', request);
  const quoteId = task.quotes[1].id, before = await dispatch('draftGet', { quoteId, scenario: task.scenario });
  const catalog = (await dispatch('catalog')).catalog;
  await dispatch('saveCatalog', { catalog: { ...catalog, items: catalog.items.map(item => item.line.id === monthly.line.id ? { ...item, line: { ...item.line, price: '9999' } } : item) }, expectedRevision: 1 });
  const retry = await dispatch('companionCreate', request);
  assert.equal(retry.quotes.length, 2); assert.deepEqual((await dispatch('draftGet', { quoteId, scenario: task.scenario })).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('切到配套后源报价迟到建议只归源报价，成员和任务目标越界拒绝', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const original = await dispatch('draftGet'), oldBasis = await readBasis(view), monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const event = { eventId: 'target:1', conversationId: 'target', executionId: 'target', turnId: 'pair' };
  await view.conversationEvent('onTurnStarted', event);
  const pair = await agentTool('suggest-quote', { basis: oldBasis, companion: { name: '运维目标', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'target-pair', tool: { kind: 'app', key: 'suggest-quote', name: '配套' }, phase: 'succeeded', result: pair });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' }); await view.click('创建配套草稿');
  const task = await dispatch('taskGet'), rootId = view.nodes().find(node => node.type === 'ConversationRoot').id;
  await assert.rejects(() => agentTool('suggest-quote', { basis: oldBasis, note: '旧无目标候选' }), /已更新/);
  await view.conversationEvent('onTurnStarted', { ...event, turnId: 'adjust' });
  const adjustment = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: original.input.lines[0].id, quantity: '3' }] });
  await view.click(`引用 ${original.input.lines[0].name}`);
  const reference = (await view.prepareTurn()).references[0];
  assert.equal(reference.value.quoteId, task.quotes[0].id);
  await view.click('编辑运维目标'); await view.change(`${monthly.line.name}数量`, '2.');
  await assert.rejects(view.prepareTurn(), /引用不属于当前报价/);
  await view.conversationEvent('onToolCall', { ...event, turnId: 'adjust', toolCallId: 'target-late', tool: { kind: 'app', key: 'suggest-quote', name: '修改实施' }, phase: 'succeeded', result: adjustment });
  await view.conversationEvent('onTurnFinished', { ...event, turnId: 'adjust', status: 'completed' });
  assert.equal(view.field(`${monthly.line.name}数量`).value, '2.'); assert.equal(view.button('接受所选修订'), undefined);
  assert.equal(view.button('核对本次修改').props.disabled, true, '源报价工具卡不能审阅到当前配套报价');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, rootId);
  await view.click(`编辑${original.input.title}`); await view.selectChange('接受报价明细与周期', true); await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${original.input.lines[0].name}数量`)?.value === '3', '目标报价采用应完成');
  assert.equal(view.field(`${original.input.lines[0].name}数量`).value, '3');
  assert.equal((await dispatch('draftGet', { quoteId: task.quotes[1].id, scenario: task.scenario })).input.lines[0].quantity, '2.');
  await assert.rejects(() => agentTool('read-quote', { scenario: 'quote:other', quoteId: task.quotes[0].id }), /任务|报价/);
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_b';
  await assert.rejects(() => agentTool('read-quote', { scenario: task.scenario, quoteId: task.quotes[0].id }), /任务|报价/);
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_a';
  await assert.rejects(() => dispatch('draftPut', { input: original.input, sourceId: '', opportunityId: 'opp_1', conversationScenario: task.scenario }), /目标/);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('配套报价创建后独立切换和刷新，半输入不丢失，分别正式保存且不互相覆盖', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), before = await dispatch('draftGet');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const event = { eventId: 'pair:1', conversationId: 'pair', executionId: 'pair', turnId: 'pair' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), companion: { name: '一年运维', mode: 'recurring', patch: { months: '12', delivery: '一年内按约提供运维', serviceContract: { start: '2026-11-01', billing: 'monthly', quota: '明确服务额度' }, changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  assert.ok(result.preparedAt); assert.equal(await dispatch('taskGet'), null);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'pair-tool', tool: { kind: 'app', key: 'suggest-quote', name: '配套建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.equal(await dispatch('taskGet'), null);
  assert.ok(view.text().includes('第12期'), '配套核对展示实际按月结算，而非遗留比例付款');
  assert.equal(view.text().includes('付款：合同生效，预付全期费用'), false);
  await view.click('保留当前报价'); assert.equal(await dispatch('taskGet'), null);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.conversationEvent('onTurnStarted', { ...event, turnId: 'pair-again' });
  await view.conversationEvent('onToolCall', { ...event, turnId: 'pair-again', toolCallId: 'pair-again', tool: { kind: 'app', key: 'suggest-quote', name: '配套建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, turnId: 'pair-again', status: 'completed' });
  await view.click('创建配套草稿');
  await expectEventually(view, async () => !!await dispatch('taskGet'), '配套创建异步完成后读取任务');
  const task = await dispatch('taskGet'); assert.equal(task.quotes.length, 2);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('编辑一年运维');
  assert.equal(view.field('方案名称').value, '一年运维'); assert.equal(view.field(`${monthly.line.name}数量`).value, '1');
  await view.change(`${monthly.line.name}数量`, '2.');
  await view.click(`编辑${before.input.title}`); assert.equal(view.field('方案名称').value, before.input.title);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await acknowledge(view); await view.click(saveName(view)); await view.ready();
  assert.equal(platform.state.records.length, 1);
  await view.click('编辑一年运维'); assert.equal(view.field(`${monthly.line.name}数量`).value, '2.');
  assert.equal(view.button(saveName(view)).props.disabled, true);
  await view.change(`${monthly.line.name}数量`, '2'); await acknowledge(view); await view.click(saveName(view)); await view.ready();
  assert.equal(platform.state.records.length, 2); assert.equal(platform.state.files.length, 2);
  const savedProject = await dispatch('load', platform.state.records[0].recordId), savedService = await dispatch('load', platform.state.records[1].recordId);
  assert.equal(savedProject.snapshot.input.mode, 'project'); assert.equal(savedService.snapshot.input.mode, 'recurring');
  assert.deepEqual(savedProject.snapshot.input.lines, before.input.lines);
  assert.equal(savedService.snapshot.input.lines[0].quantity, '2');
  assert.equal(savedService.snapshot.input.months, '12'); assert.equal(savedService.snapshot.input.serviceContract.start, '2026-11-01');
  assert.equal(savedService.snapshot.input.serviceContract.quota, '明确服务额度');
  assert.notEqual(savedProject.version.recordId, savedService.version.recordId);
  assert.equal(savedProject.snapshot.conversationScenario, savedService.snapshot.conversationScenario);
  const customerDocument = domain.publicDocument(savedService.snapshot);
  assert.equal(customerDocument.billingSchedule.length, 12);
  assert.equal(customerDocument.billingSchedule.reduce((sum, period) => sum + BigInt(period.amount), 0n), BigInt(savedService.snapshot.totals.total));
  assert.equal('internalNote' in customerDocument, false);
  view.dispose();
  const restored = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'trial', { params: {} }); t.after(restored.dispose); await restored.ready(); await openEditorFields(restored);
  assert.equal(restored.field('方案名称').value, '一年运维'); assert.equal(restored.field(`${monthly.line.name}数量`).value, '2');
  await restored.click(`编辑${before.input.title}`); assert.equal(restored.field('方案名称').value, before.input.title);
  assert.equal(restored.nodes().find(node => node.type === 'ConversationRoot').props.scenario, root.props.scenario);
  restored.confirm(false); await restored.click('新建空白试算');
  assert.equal((await dispatch('taskGet')).quotes.length, 2);
  assert.equal(restored.field('方案名称').value, before.input.title, '已保存当前份也不能静默离开其他配套草稿');
  assert.equal(platform.state.records.length, 2); assert.equal(view.faults.length, 0); assert.equal(restored.faults.length, 0);
});

test('多方案替代候选比较不写草稿，选择隔离且采用一套后整批失效可撤销', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), line = before.input.lines[0], event = { eventId: 'multi:1', conversationId: 'multi', executionId: 'multi', turnId: 'multi' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), alternatives: [
    { name: '标准范围', reason: '客户选择2人天', patch: { changes: [{ action: 'update', lineId: line.id, quantity: '2' }], note: '标准说明' } },
    { name: '增强范围', reason: '客户选择4人天', patch: { changes: [{ action: 'update', lineId: line.id, quantity: '4' }], note: '增强说明' } },
  ] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'multi-tool', tool: { kind: 'app', key: 'suggest-quote', name: '多方案' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange('接受报价明细与周期', true);
  await view.click('审阅增强范围'); assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  await view.selectChange('接受报价说明', true);
  await view.click('审阅标准范围'); assert.equal(view.checkbox('接受报价明细与周期').props.checked, true); assert.equal(view.checkbox('接受报价说明').props.checked, false);
  await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '2', '已选方案采用应完成');
  assert.equal(view.field(`${line.name}数量`).value, '2', view.text());
  assert.equal((await dispatch('draftGet')).input.note, before.input.note);
  assert.equal(view.button('审阅增强范围'), undefined);
  await view.click('撤销明细操作');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === before.input.lines[0].quantity, '撤销应等待原草稿落盘后核对全部字段');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('选择采用只改已选明细、重算金额并可撤销，未选说明与新候选选择隔离', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const form = [...view.forms.values()].find(form => form.fields.lines), before = structuredClone(form.values), line = form.values.lines[0];
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const event = { eventId: 'select:1', conversationId: 'select', executionId: 'select', turnId: 'select' };
  const emit = async turnId => {
    await view.conversationEvent('onTurnStarted', { ...event, turnId });
    const result = await agentTool('suggest-quote', { basis: await readBasis(view), note: '模型额外建议', changes: [{ action: 'update', lineId: line.id, quantity: '4' }] });
    await view.conversationEvent('onToolCall', { ...event, turnId, toolCallId: `tool-${turnId}`, tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result });
    await view.conversationEvent('onTurnFinished', { ...event, turnId, status: 'completed' });
  };
  await emit('first'); await view.click('选择修订');
  assert.equal(view.button('接受所选修订').props.disabled, true);
  assert.equal(view.checkbox('接受报价说明').props.checked, false); assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  assert.deepEqual(form.values, before);
  const continueBeforeSelection = view.captureClick('收起选择'), adoptBeforeSelection = view.captureClick('接受所选修订');
  const allBeforeSelection = view.captureClick('全选修订'), clearBeforeSelection = view.captureClick('清空选择');
  const chooseBeforeSelection = () => view.selectChange('接受报价明细与周期', true);
  await view.selectChange('接受报价明细与周期', true);
  await allBeforeSelection(); assert.equal(view.checkbox('接受报价说明').props.checked, true);
  await clearBeforeSelection(); assert.equal(view.button('接受所选修订').props.disabled, true);
  await chooseBeforeSelection();
  await continueBeforeSelection(); await view.click('收起助手');
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, true); assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  const pricing = await loadDomain('src/domain/quote.ts');
  const draft = await dispatch('draftGet');
  const expected = pricing.calculateDraftPricing({ ...draft.input, lines: draft.input.lines.map((item, index) => index === 0 ? { ...item, quantity: '4' } : item) });
  assert.ok(view.text().includes(pricing.formatMoney(expected.total, before.currency)));
  await adoptBeforeSelection();
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '4', '远端重验与采用完成后才检查新草稿');
  const adopted = [...view.forms.values()].find(form => form.fields.lines).values;
  assert.equal(adopted.lines[0].quantity, '4'); assert.equal(adopted.note, before.note); assert.deepEqual(adopted.lines.slice(1), before.lines.slice(1));
  assert.equal(view.checkbox('接受报价说明'), undefined);
  await view.click('撤销明细操作'); assert.deepEqual([...view.forms.values()].find(form => form.fields.lines).values, before);
  await emit('second'); await view.click('选择修订'); assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  await view.click('全选修订'); assert.equal(view.checkbox('接受报价说明').props.checked, true);
  await view.click('清空选择'); assert.equal(view.button('接受所选修订').props.disabled, true); assert.deepEqual(form.values, before);
  await view.selectChange('接受报价明细与周期', true);
  await emit('third'); await view.click('选择修订'); assert.equal(view.button('接受所选修订').props.disabled, true); assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('选择采用冻结明细拆分与周期整组，重验期间选择和重复采用不能改变结果', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'recurring');
  const before = await dispatch('draftGet'), line = before.input.lines[0], addition = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const event = { eventId: 'atomic:1', conversationId: 'atomic', executionId: 'atomic', turnId: 'atomic' };
  await view.conversationEvent('onTurnStarted', event);
  const patch = { basis: await readBasis(view), months: '24', serviceContract: { billing: 'quarterly' }, note: '未选说明', changes: [{ action: 'update', lineId: line.id, quantity: '1' }, { action: 'add', catalogItemId: addition.line.id, quantity: '2' }] };
  const result = await agentTool('suggest-quote', patch);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'atomic-tool', tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.equal(view.fields().filter(control => control.node.type === 'Checkbox' && control.label.startsWith('接受')).length, 2);
  await view.click('选择修订');
  await view.selectChange('接受报价明细与周期', true);
  const originalGet = globalThis.ZHIKE_APP_KV.get;
  let enter, release, held = false;
  const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  globalThis.ZHIKE_APP_KV.get = async key => { if (!held) { held = true; enter(); await gate; } return originalGet(key); };
  t.after(() => { release(); globalThis.ZHIKE_APP_KV.get = originalGet; });
  const pending = view.click('接受所选修订');
  await entered;
  try {
  await view.ready();
  assert.equal(view.checkbox('接受报价明细与周期').props.disabled, true);
  assert.equal(view.button('接受所选修订').props.disabled, true);
  // 模拟冻结前已进入桥接队列的选择/重复事件，App自己的重入门禁仍须拒绝。
  await view.change('接受报价说明', true);
  await view.dispatch(view.button('接受所选修订').props.onClick.callbackId);
  assert.equal(view.checkbox('接受报价说明').props.checked, false);
  } finally { release(); }
  await pending;
  for (let tries = 0; tries < 100 && view.checkbox('接受报价明细与周期'); tries++) await view.ready();
  const after = await dispatch('draftGet');
  assert.equal(after.input.months, '24'); assert.equal(after.input.serviceContract.billing, 'quarterly');
  assert.equal(after.input.serviceContract.quota, before.input.serviceContract.quota); assert.equal(after.input.note, before.input.note);
  assert.equal(after.input.lines[0].id, line.id); assert.equal(after.input.lines[0].quantity, '1');
  assert.equal(after.input.lines.length, before.input.lines.length + 1); assert.equal(after.input.lines.at(-1).catalogItemId, addition.line.id);
  assert.equal(after.input.lines.at(-1).price, addition.line.price); assert.equal(after.input.lines.at(-1).kind, 'monthly');
  await view.click('撤销明细操作');
  const undone = await dispatch('draftGet'); assert.deepEqual(undone.input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('选择采用重验发现目录变化时保留选择，人工半输入使已选候选过期且不覆盖', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: 'select-stale:1', conversationId: 'select-stale', executionId: 'select-stale', turnId: 'select-stale' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '4' }], note: '不应采用的说明' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'select-stale-tool', tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.selectChange('接受报价明细与周期', true);
  platform.state.catalogSetting.revision++;
  await view.click('接受所选修订');
  await expectEventually(view, () => view.text().includes('已同步报价或目录已更新'), '采用重验失败应显示原因');
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, true); assert.equal(view.checkbox('接受报价说明').props.checked, false);
  assert.equal(view.field(`${line.name}数量`).value, line.quantity);
  await view.change(`${line.name}数量`, '2.');
  assert.equal(view.button('接受所选修订').props.disabled, true);
  await view.dispatch(view.button('接受所选修订').props.onClick.callbackId);
  assert.equal(view.field(`${line.name}数量`).value, '2.');
  assert.equal((await dispatch('draftGet')).input.note, before.input.note);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('AI单份闭环读取真实目录、校验版本、调整后核价，旧建议及成员越界不能写入', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), scenario = root.props.scenario;
  const identity = { eventId: 'workspace:1', conversationId: 'workspace', executionId: 'workspace', turnId: 'workspace' };
  await view.conversationEvent('onTurnStarted', identity);
  const source = await agentTool('read-quote', { scenario });
  const data = contextData(source.context.join(''));
  assert.equal(data.scenario, scenario); assert.equal(data.catalog.items.length, sampleCatalog().items.length);
  assert.equal('internalNote' in data.quote, false);
  const line = data.quote.lines[0], quantity = '1.75';
  const patch = { basis: source.basis, changes: [{ action: 'update', lineId: line.id, quantity }], facts: [{ text: '调整本次工作量', source: '用户要求改为1.75' }], checks: [{ label: '工作量依据', status: 'pending', detail: '需客户确认', source: '用户要求先估算' }] };
  const result = await agentTool('suggest-quote', patch);
  await view.conversationEvent('onToolCall', { ...identity, toolCallId: 'workspace-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...identity, status: 'completed' });
  assert.notEqual(view.field(`${line.name}数量`).value, quantity);
  assert.equal(view.button('接受所选修订').props.disabled, true);
  await view.click('全选调整'); await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === quantity, '异步采用完成后显示新工作量');
  assert.equal(view.field(`${line.name}数量`).value, quantity);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  await assert.rejects(() => agentTool('suggest-quote', patch), /已更新/);
  await assert.rejects(() => agentTool('suggest-quote', { title: '无依据' }), /先读取/);
  await assert.rejects(() => agentTool('read-quote', { scenario: 'quote:another' }), /尚未同步或已切换/);
  const latest = await agentTool('read-quote', { scenario });
  await assert.rejects(() => agentTool('suggest-quote', { basis: latest.basis, matches: [{ catalogItemId: 'forged', reason: '伪造', source: '无', uncertainty: '' }] }), /不在当前目录/);
  await view.conversationEvent('onTurnStarted', { ...identity, turnId: 'next' });
  const later = await agentTool('suggest-quote', { basis: latest.basis, title: '旧方案标题' });
  await view.change(`${line.name}数量`, '2.');
  await view.conversationEvent('onToolCall', { ...identity, turnId: 'next', toolCallId: 'late', tool: { kind: 'app', key: 'suggest-quote', name: '调整建议' }, phase: 'succeeded', result: later });
  await view.conversationEvent('onTurnFinished', { ...identity, turnId: 'next', status: 'completed' });
  assert.equal(view.button('接受所选修订').props.disabled, true); assert.equal(view.field(`${line.name}数量`).value, '2.');
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_b';
  await assert.rejects(() => agentTool('read-quote', { scenario }), /尚未同步或已切换/);
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_a';
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('无会话分区的旧报价草稿恢复后自动暂存与AI读取使用当前报价分区', async t => {
  const { platform, view } = await workspaceView(t);
  const input = defaultInput();
  const saved = await dispatch('save', { input: { ...input, commercialReview: domain.reviewBasis(input) }, sourceId: '', opportunityId: 'opp_1', opportunityName: '智能产线采购', operationKey: crypto.randomUUID(), savedAt: '2026-10-11T08:00:00.000Z' });
  await dispatch('draftPut', { input, sourceId: saved.version.recordId, opportunityId: 'opp_1' });
  await view.click('当前报价'); await openEditorFields(view); await view.ready();
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const source = await agentTool('read-quote', { scenario: root.props.scenario });
  assert.equal(source.basis.scenario, root.props.scenario);
  assert.equal(contextData(source.context.join('')).quote.title, input.title);
  assert.equal(platform.state.records.length, 1); assert.equal(platform.state.files.length, 1);
});

test('真实 SDK 草稿函数保留未完成输入且可信成员隔离，不产生 Record 或附件', async t => {
  const { platform } = await workspaceView(t);
  const input = defaultInput(); input.lines[0].quantity = ''; input.lines[0].price = '-';
  const draft = await dispatch('draftPut', { input, sourceId: '', opportunityId: '' });
  assert.equal(draft.input.lines[0].quantity, '');
  assert.equal((await dispatch('draftGet')).input.lines[0].price, '-');
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_b';
  assert.equal(await dispatch('draftGet'), null);
  await assert.rejects(() => dispatch('draftGet', { memberId: 'member_a' }), /不支持的字段/);
  await assert.rejects(() => dispatch('draftPut', { input, sourceId: '', opportunityId: '', memberId: 'member_a' }), /格式/);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('真实 Guest 自动暂存半填写试算，卸载重开恢复 SDK 字段且不写正式数据', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加临时明细');
  await view.change('新增明细名称', '待核价服务'); await view.change('待核价服务数量', ''); await view.change('待核价服务单价', '-');
  for (let tries = 0; tries < 50 && !(await dispatch('draftGet'))?.input.lines.some(line => line.price === '-'); tries++) await delay(10);
  assert.equal((await dispatch('draftGet')).input.lines[0].price, '-');
  const scenario = view.nodes().find(node => node.type === 'ConversationRoot').props.scenario;
  assert.equal((await dispatch('draftGet')).conversationScenario, scenario);
  view.dispose();
  const restored = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'quotation', { params: {} });
  t.after(restored.dispose); await restored.ready(); await restored.click('恢复编辑'); await openEditorFields(restored); await restored.ready(); await restored.click('编辑 待核价服务');
  assert.ok(restored.field('待核价服务数量'), `${restored.text()} ${JSON.stringify(restored.faults)}`);
  assert.equal(restored.field('待核价服务数量').value, ''); assert.equal(restored.field('待核价服务单价').value, '-');
  assert.equal(restored.button('保存报价'), undefined);
  assert.equal(restored.nodes().find(node => node.type === 'ConversationRoot').props.scenario, scenario);
  assert.equal(restored.field('待核价服务名称').value, '待核价服务'); assert.equal(restored.faults.length, 0);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('独立 Pages 暂存失败阻止导航，成功后往返目录与设置保留半输入，零业务写入', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加临时明细');
  await view.change('新增明细名称', '待核价条目'); await view.change('待核价条目数量', ''); await view.change('待核价条目单价', '-');
  const scenario = view.nodes().find(node => node.type === 'ConversationRoot').props.scenario;
  const originalSet = globalThis.ZHIKE_APP_KV.set;
  globalThis.ZHIKE_APP_KV.set = async () => { throw new Error('暂存服务不可用'); };
  try {
    await view.click('产品与服务');
    assert.equal(view.field('待核价条目数量').value, ''); assert.equal(view.field('待核价条目单价').value, '-');
    assert.ok(view.text().includes('当前输入已保留'));
  } finally { globalThis.ZHIKE_APP_KV.set = originalSet; }
  await view.click('产品与服务'); assert.equal(view.field('待核价条目数量'), undefined);
  await view.click('当前报价'); await openEditorFields(view); await expectEventually(view, () => !!view.field('待核价条目数量'), '草稿明细恢复后再核对半输入'); assert.equal(view.field('待核价条目数量').value, ''); assert.equal(view.field('待核价条目单价').value, '-');
  await view.click('报价设置'); await view.click('当前报价'); await openEditorFields(view);
  assert.equal(view.field('待核价条目数量').value, '');
  const draft = await dispatch('draftGet'); assert.equal(draft.input.lines[0].price, '-');
  assert.equal(draft.conversationScenario, scenario); assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').props.scenario, scenario);
  assert.equal('selected' in draft.input.lines[0], false); assert.equal('batchDiscount' in draft.input, false);
  for (const [quantity, price, discount] of [['0.', '12.', '0.'], ['1.0001', '99999999.1234', '12.3456']]) {
    await view.change('待核价条目数量', quantity); await view.change('待核价条目单价', price); await view.change('待核价条目优惠', discount);
    await view.click('产品与服务'); await view.click('当前报价'); await openEditorFields(view);
    assert.equal(view.field('待核价条目数量').value, quantity); assert.equal(view.field('待核价条目单价').value, price);
    assert.equal((await dispatch('draftGet')).input.lines[0].discount, discount);
  }

  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('同模式新建清除旧条目与来源，取消替换可继续原草稿', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加临时明细'); await view.change('新增明细名称', '原报价条目');
  view.confirm(false); await view.click('新建空白试算'); assert.equal(view.field('原报价条目数量').value, '1');
  view.confirm(true); await view.click('新建空白试算'); await view.linesReady(0);
  const draft = await dispatch('draftGet'); assert.equal(draft.input.lines.length, 0); assert.equal(draft.sourceId, ''); assert.equal(draft.opportunityId, '');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('已显示顶部导航在金额合法变非法后仍有效，跨页恢复最新空数量', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加临时明细'); await view.change('新增明细名称', '连续录入条目');
  await view.change('连续录入条目单价', '350');
  const navigateToCatalog = view.captureClick('产品与服务');
  await view.change('连续录入条目数量', ''); await navigateToCatalog();
  assert.equal(view.field('连续录入条目数量'), undefined); await view.click('当前报价');
  await expectEventually(view, async () => { await openEditorFields(view); return !!view.field('连续录入条目数量'); }, '跨页恢复的表单就绪');
  assert.equal(view.field('连续录入条目数量').value, ''); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('已显示的详情关闭与商务核对操作在继续输入后仍处理最新内容', async t => {
  const { view } = await workspaceView(t); await start(view);
  const count = [...view.forms.values()].find(form => form.fields.lines).values.lines.length;
  const copy = view.captureClick('复制 M2 智能加工主设备');
  await view.change('M2 智能加工主设备数量', '3'); await copy();
  await view.linesReady(count + 1); await view.click('撤销明细操作'); await view.linesReady(count);
  await view.change('M2 智能加工主设备选中明细', true);
  const discount = view.captureClick('应用优惠');
  await view.change('批量优惠 %', '5'); await discount();
  await view.linesReady(count); assert.equal(view.field('M2 智能加工主设备优惠').value, '5');
  await view.click('撤销明细操作'); await view.linesReady(count);
  await view.click('编辑 M2 智能加工主设备');
  const close = view.captureClick('关闭明细详情');
  await view.change('M2 智能加工主设备说明', '补充确认范围'); await close();
  assert.equal(view.field('M2 智能加工主设备名称'), undefined);
  await view.click('交付条款');
  const confirmLatest = view.captureClick('已核对范围与商务条件');
  await view.change('交付安排', '最新确认的范围与交付时间'); await confirmLatest();
  assert.ok(view.button('已核对')); assert.equal(view.faults.length, 0);
});

test('已保存且未修改的报价返回列表再重开不重复确认；源身份仍经过服务端读取', async t => {
  const { platform, view } = await workspaceView(t); await start(view); await acknowledge(view); await view.click(saveName(view));
  view.confirm(false); await view.click('报价记录'); await view.click('打开报价'); await openEditorFields(view);
  assert.equal(view.field('M2 智能加工主设备数量').value, '2'); assert.ok(view.text().includes('已保存版本'));
  await view.change('M2 智能加工主设备数量', '3'); await view.click('报价记录'); await view.click('打开报价'); await openEditorFields(view);
  assert.equal(view.field('M2 智能加工主设备数量'), undefined, '修改后的草稿需要确认，取消留在报价列表');
  await view.click('继续编辑'); await openEditorFields(view); assert.equal(view.field('M2 智能加工主设备数量').value, '3');
  assert.equal(platform.state.records.length, 1); assert.equal(view.faults.length, 0);
});
async function start(view, mode = 'equipment', withProducts = true) {
  await view.click('手动录入'); await view.click(`开始${{ equipment: '设备产品', distribution: '分销批发', project: '项目服务', recurring: '周期服务' }[mode]}报价`);
  if (!withProducts) return;
  const quote = presetQuote(mode);
  await view.click('添加产品／服务');
  const lines = quote.lines.filter(line => line.included);
  for (const line of lines) await view.change(`选择 ${line.name}`, true);
  await view.click(`加入报价（${lines.length}）`);
  for (const line of lines) if (line.discount !== '0') await view.change(`${line.name}优惠`, line.discount);
  await view.click('交付条款');
  await view.change('交付安排', quote.delivery); await view.change('质保与支持', quote.warranty); await view.change('对客条款', quote.note);
  await view.click('报价明细');
}
async function acknowledge(view) {
  if (view.button('返回编辑报价')) await view.click('返回编辑报价'); else if (view.button('编辑报价')) await view.click('编辑报价'); await view.click('报价明细');
  const owner = [...view.forms.values()].find(form => form.fields.lines);
  for (const [index, item] of (owner?.values.projectItems ?? []).entries()) {
    if (item.outcome && item.acceptance) continue;
    const line = owner.values.lines.find(line => line.id === item.lineId);
    await view.click(`编辑 第${index + 1}项 ${line.name}成果`);
    if (!item.outcome) await view.change(`本项交付成果 ${index + 1}`, `${line.name}成果清单`);
    if (!item.acceptance) await view.change(`本项验收依据 ${index + 1}`, '按双方确认的成果清单评审');
  }
  await view.click('交付条款');
  if (view.field('服务额度与频次') && !view.field('服务额度与频次').value) await view.change('服务额度与频次', '每月服务报告与一次巡检');
  const button = view.button('已核对范围与商务条件');
  if (button && !button.props.disabled) await view.click('已核对范围与商务条件');
}
const saveName = view => view.button('保存报价') ? '保存报价' : '保存为新版本';
// SDK字段级回归显式进入完整编辑器；默认结果页另由QIE用例验证。
async function openEditorFields(view) { await view.ready(); if (!view.field('方案名称') && view.button('编辑明细与条件')) await view.click('编辑明细与条件'); }
async function reopen(view) { await view.click('返回报价单'); await view.click('打开报价'); await openEditorFields(view); }

test('首次启用进入AI目录而不恢复旧编辑器，报价方资料仍独立校验', async t => {
  const { platform, view } = await workspaceView(t, false);
  assert.ok(view.button('启用报价功能')); assert.equal(platform.state.records.length, 0);
  await view.click('启用报价功能'); await view.click('产品与服务'); await view.click('浏览目录');
  for (const label of ['维护目录', '新增目录项', '保存并启用目录', '启用新版企业目录']) assert.equal(view.visibleButton(label), false);
  assert.ok(view.nodes().some(node => node.type === 'ConversationRoot'));
  assert.equal(platform.state.catalogSetting.value, null); assert.equal(platform.state.records.length, 0);
  await dispatch('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: platform.state.catalogSetting.revision });
  await view.click('← 报价搭档'); await view.click('报价记录'); await start(view, 'equipment', false);
  await view.click('添加临时明细'); await view.change('新增明细名称', '企业实际产品'); await view.change('企业实际产品单价', '350');
  assert.equal(view.button(saveName(view)).props.disabled, true); assert.ok(view.text().includes('完善报价方名称'));
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('实际 Guest 空白新建后选品重算，非法输入保留；比较不编造基准', async t => {
  const { view } = await workspaceView(t); await start(view);
  assert.ok(view.text().includes('¥218,090.00'), view.text());
  await view.change('M2 智能加工主设备数量', '3'); assert.ok(view.text().includes('¥308,490.00'));
  await view.change('M2 智能加工主设备数量', '-1'); assert.ok(view.text().includes('报价中有待完成内容'));
  assert.equal(view.field('M2 智能加工主设备数量').value, '-1');
  await view.change('M2 智能加工主设备数量', '2'); await view.click('方案比较');
  assert.equal(view.text().includes('选择一份报价作为比较基准'), true);
  assert.equal(view.field('比较基准').options.length, 1);
  await view.click('报价预览'); assert.ok(view.nodes().some(node => node.props['aria-label'] === '客户报价件')); assert.equal(view.faults.length, 0);
});

test('成果错误定位打开对应明细，不能停留在之前展开的成果项', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const rows = [...view.forms.values()].find(form => form.fields.lines).values.lines;
  await view.click(`编辑 第1项 ${rows[0].name}成果`);
  assert.ok(view.field('本项交付成果 1'));
  await view.click('第2项 · 请写明本项交付成果。');
  assert.ok(view.field('本项交付成果 2'), '核对清单应展开有问题的成果项');
  assert.equal(view.field('本项交付成果 1'), undefined);
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('快速调整工作量后打开成果仍有效，不能因状态刷新使已显示的入口失效', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const rows = [...view.forms.values()].find(form => form.fields.lines).values.lines;
  const open = view.captureClick(`编辑 第2项 ${rows[1].name}成果`);
  await view.change(`${rows[0].name}数量`, '10'); await open();
  assert.ok(view.field('本项交付成果 2'));
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('修改报价名称后立即选品，已显示目录入口仍可使用最新报价状态', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'recurring', false);
  const open = view.captureClick('添加产品／服务');
  await view.change('方案名称', '周期服务核价'); await open();
  assert.ok(view.text().includes('勾选所需产品与服务'));
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('临时项目成果追加失败回退明细并提示，重试不会重复明细或写业务记录', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project', false);
  view.failAppendAfter(2); await view.click('添加临时明细'); await view.ready();
  let owner = [...view.forms.values()].find(form => form.fields.lines);
  assert.equal(owner.values.lines.length, 0); assert.equal(owner.values.projectItems.length, 0);
  assert.ok(view.text().includes('本次明细加入失败。'));
  assert.equal((await dispatch('draftGet')).input.lines.length, 0, '回退到空明细后不能恢复此前中间态孤立明细');
  await view.click('添加临时明细'); await view.ready();
  owner = [...view.forms.values()].find(form => form.fields.lines);
  assert.equal(owner.values.lines.length, 1); assert.equal(owner.values.projectItems.length, 1);
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('实际 SDK RPC 选商机、上传失败重试、真实报价基准与草稿返回保留', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  assert.ok(view.text().includes('启明制造股份有限公司')); assert.equal(view.nodes().some(node => node.props['aria-label'] === '关联商机'), false);
  await view.change('M2 智能加工主设备数量', '3'); platform.state.failUpload = 1; await acknowledge(view); await view.click(saveName(view));
  assert.ok(view.text().includes('当前报价输入已保留')); assert.equal(platform.state.records[0].values.quote_state, 'pending');
  await acknowledge(view); await view.click(saveName(view)); assert.equal(platform.state.records.length, 1); assert.equal(view.button(saveName(view)).props.disabled, true);
  await reopen(view); await view.change('M2 智能加工主设备数量', '2');
  await view.click('返回报价单'); await view.click('继续编辑');
  await expectEventually(view, () => !!view.field('方案名称') || !!view.button('编辑明细与条件'), '继续编辑应恢复可进入完整编辑器的界面');
  await openEditorFields(view); assert.ok(view.field('M2 智能加工主设备数量'), `${view.text()} ${JSON.stringify(view.faults)}`); assert.equal(view.field('M2 智能加工主设备数量').value, '2');
  await view.click('方案比较'); await view.change('比较基准', platform.state.records[0].recordId); await view.click('载入比较基准');
  assert.ok(view.text().includes('¥308,490.00')); assert.ok(view.text().includes('¥218,090.00')); assert.equal(view.faults.length, 0);
});

test('离线自动读取失败不制造保存结果，也不注入报价', async t => {
  const view = guestView(); t.after(view.dispose); await view.ready();
  assert.ok(view.button('重新加载')); assert.equal(view.text().includes('¥218,090.00'), false);
  assert.equal(view.button('新建报价'), undefined); assert.equal(view.nodes().some(node => node.type === 'ConversationComposer'), false); assert.equal(view.button(saveName(view)), undefined);
});

for (const scenario of [
  { mode: 'equipment', title: '客户设备方案', edits: [['M2 智能加工主设备名称', '客户定制主机'], ['客户定制主机数量', '3'], ['标准配套组件包数量', '3']], total: '31357500' },
  { mode: 'distribution', title: '耗材年度采购', edits: [['工业耗材 A起订量', '60'], ['工业耗材 A第一档上限', '150'], ['工业耗材 A超档单价', '160'], ['工业耗材 A数量', '200']], total: '3616000' },
  { mode: 'project', title: '客户上线项目', edits: [['高级顾问服务数量', '12.5'], ['实施与交付服务数量', '25']], total: '11925000' },
  { mode: 'recurring', title: '半年维护方案', edits: [['合同周期（月）', '6'], ['设备维护订阅数量', '50']], total: '6042000' },
]) test(`${scenario.mode} 空白新建、目录选品到保存重开，金额与商业条件一致`, async t => {
  const { platform, view } = await workspaceView(t); await start(view, scenario.mode); await view.change('方案名称', scenario.title);
  for (const [label, value] of scenario.edits) { if (/起订量|第一档上限|超档单价/.test(label)) { if (!view.button('调整 工业耗材 A 档价')) await view.click('编辑 工业耗材 A'); await view.click('调整 工业耗材 A 档价'); const field = label.endsWith('起订量') ? '起订量' : label.endsWith('第一档上限') ? '第一档上限' : '超档未税单价'; await view.change(field, value); await view.click('确认价格规则'); } else await view.change(label, value); }
  await view.click('交付条款'); await view.change('交付安排', '双方确认范围后交付，现场条件由客户准备。'); await view.change('对客条款', '客户确认后排期，变更另行报价。'); await view.change('内部备注', '内部底价不进入客户件'); await acknowledge(view); await view.click(saveName(view));
  assert.equal(platform.state.records[0].values.quote_total_cents, scenario.total); await reopen(view);
  await view.click('交付条款'); assert.equal(view.field('交付安排').value, '双方确认范围后交付，现场条件由客户准备。');
  await view.click('报价预览'); assert.ok(view.text().includes(scenario.title)); assert.ok(view.text().includes('变更另行报价')); assert.equal(view.text().includes('内部底价'), false); assert.equal(view.faults.length, 0);
});

test('临时明细与付款节点可编辑，删除最后明细回到空白并阻止保存', async t => {
  const { view } = await workspaceView(t); await start(view);
  await view.click('添加临时明细'); await view.change('新增明细名称', '客户验收培训'); await view.change('客户验收培训单价', '1500'); assert.ok(view.text().includes('¥219,785.00'));
  await view.click('删除 客户验收培训'); assert.ok(view.text().includes('¥218,090.00'));
  await view.click('付款计划'); await view.click('添加付款节点'); await view.change('付款触发条件 4', '质保结束'); await view.change('付款比例 4', '5'); assert.ok(view.text().includes('付款比例合计须为 100%'));
  await view.change('付款比例 3', '5'); assert.equal(view.text().includes('报价中有待完成内容'), false);
  await view.click('删除付款节点 4'); await view.change('付款比例 3', '10'); await view.click('报价明细');
  for (const line of presetQuote('equipment').lines.filter(line => line.included)) await view.click(`删除 ${line.name}`);
  assert.equal(view.button(saveName(view)).props.disabled, true); assert.equal(view.faults.length, 0);
});

test('目录权限、过期修订和选入价格冻结经实际 SDK 验证', async t => {
  const { platform, view } = await workspaceView(t, false); await view.click('启用报价功能');
  const before = await dispatch('catalog'); assert.deepEqual(before.catalog.items, []);
  const request = { input: defaultInput(), sourceId: '', opportunityId: '', opportunityName: '', operationKey: crypto.randomUUID(), savedAt: '2026-10-11T08:00:00.000Z' };
  await assert.rejects(() => dispatch('save', request), /企业目录/); assert.equal(platform.state.records.length, 0);
  platform.state.admin = false; await assert.rejects(() => dispatch('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: 0 }), /admin/); platform.state.admin = true;
  await dispatch('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: 0 });
  await assert.rejects(() => dispatch('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: 0 }), /重新加载/);
  await dispatch('saveCompany', { company: { schemaVersion: 1, name: '测试服务企业', address: '', phone: '', email: '' }, expectedRevision: 0 }); await view.click('刷新报价'); await start(view); await view.click('添加产品／服务'); await view.change('新增独立明细 M2 智能加工主设备', true); await view.click('加入报价（1）');
  const next = await dispatch('catalog'); next.catalog.items[0].line.price = '88000'; await dispatch('saveCatalog', { catalog: next.catalog, expectedRevision: next.revision });
  assert.equal(view.fields().filter(field => field.label === 'M2 智能加工主设备单价')[1].value, '80000');
  await acknowledge(view); await view.click(saveName(view)); assert.equal(JSON.parse(platform.state.files[0].content).input.lines.at(-1).price, '80000'); assert.equal(view.faults.length, 0);
});

test('跨执行目录恢复，长条款派生保存不丢字且历史不变', async t => {
  const { platform, view } = await workspaceView(t);
  const catalog = { ...sampleCatalog(), confirmed: true }; catalog.items[0].line.name = '企业标准机型'; catalog.items[0].line.price = '92000';
  await dispatch('saveCatalog', { catalog, expectedRevision: platform.state.catalogSetting.revision });
  await view.click('产品与服务'); await view.click('浏览目录'); assert.equal(view.visibleButton('维护目录'), false);
  await dispatch('initialize'); assert.equal((await dispatch('catalog')).catalog.items[0].line.price, '92000');
  const input = defaultInput(); input.note = '🧭中文"\\\n'.repeat(1600); input.internalNote = '内部说明'.repeat(700);
  const saved = await dispatch('save', { input: { ...input, commercialReview: domain.reviewBasis(input) }, sourceId: '', opportunityId: 'opp_1', opportunityName: '智能产线采购', operationKey: crypto.randomUUID(), savedAt: '2026-10-11T08:00:00.000Z' });
  await view.click('← 报价搭档'); await view.click('报价记录'); await view.click('刷新报价'); await view.click('打开报价'); await openEditorFields(view); await view.click('交付条款');
  const parts = view.fields().filter(field => field.label.startsWith('对客条款')); assert.ok(parts.length > 1); assert.equal(parts.map(node => node.value).join(''), input.note);
  const edited = parts[1].value + '\n追加承诺'; await view.change('对客条款（续）', edited); await acknowledge(view); await view.click(saveName(view));
  assert.equal(platform.state.records.length, 2); const updated = await dispatch('load', platform.state.records[1].recordId); assert.equal(updated.snapshot.input.note, parts[0].value + edited + parts.slice(2).map(node => node.value).join('')); assert.equal(updated.snapshot.input.internalNote, input.internalNote); assert.equal((await dispatch('load', saved.version.recordId)).snapshot.input.note, input.note); assert.equal(view.faults.length, 0);
});

test('普通成员不能通过已移除的目录编辑器写入，周期输入仍可修正', async t => {
  const { platform, view } = await workspaceView(t); const previous = structuredClone(platform.state.catalogSetting);
  platform.state.admin = false; await view.click('产品与服务'); await view.click('浏览目录');
  for (const label of ['维护目录', '保存目录', '保存并启用目录']) assert.equal(view.visibleButton(label), false);
  await assert.rejects(() => dispatch('saveCatalog', { catalog: sampleCatalog(), expectedRevision: previous.revision }), /admin/);
  assert.deepEqual(platform.state.catalogSetting, previous);
  await view.click('← 报价搭档'); await view.click('报价记录'); platform.state.admin = true;
  await start(view, 'recurring'); await view.change('合同周期（月）', ''); await view.click('删除 设备维护订阅');
  assert.ok(!!view.field('合同周期（月）')); await view.change('合同周期（月）', '12');
  assert.equal(view.text().includes('报价中有待完成内容'), false); assert.equal(view.faults.length, 0);
});

test('实际 Guest CRM 客户读取失败清空抬头且禁止保存，旧版保留来源快照', async t => {
  const { platform, view } = await workspaceView(t);
  await dispatch('saveCompany', { company: { schemaVersion: 1, name: '报价有限公司', address: '', phone: '', email: 'sales@example.invalid' }, expectedRevision: 1 });
  await start(view); assert.ok(view.text().includes('启明制造股份有限公司')); assert.equal(view.nodes().some(node => node.props['aria-label'] === '关联商机'), false); await view.click('报价预览');
  assert.ok(view.text().includes('启明制造股份有限公司')); assert.ok(view.text().includes('报价有限公司')); assert.equal(view.text().includes('account_1'), false); await acknowledge(view); await view.click(saveName(view));
  platform.state.account.values.name = '新客户名称'; platform.state.accountReadable = false; await view.click('商机与客户'); await view.click('更新客户抬头'); assert.equal(view.button(saveName(view)).props.disabled, true); assert.equal(view.text().includes('启明制造股份有限公司'), false); assert.ok(view.text().includes('关联客户资料读取失败'));
  await view.click('返回报价单'); await view.click('打开报价'); await openEditorFields(view); await view.click('报价预览'); assert.ok(view.text().includes('启明制造股份有限公司')); assert.equal(view.text().includes('新客户名称'), false); assert.equal(view.faults.length, 0);
});

test('Host隐藏异常时目录搜索失败保留查询，重试不产生目录写入', async t => {
  let failing = false; const queries = [];
  const { platform, view } = await workspaceView(t, true, true, { intent: 'records' }, false, async request => {
    if (request.action === 'state') return { binding: { state: 'active' }, userAuthorizationReady: true };
    if (request.action === 'review') return null;
    if (request.action === 'page') { queries.push(request.payload.query); if (failing) return { catalogError: '目录已更新，请重新读取后核对。' }; return { items: [], nextCursor: null }; }
  });
  const previous = structuredClone(platform.state.catalogSetting); await view.click('产品与服务');
  await view.selectFilter('名称、编码或需求描述', '工业网关'); failing = true; await view.click('搜索');
  await expectEventually(view, () => view.text().includes('目录已更新，请重新读取后核对。'), '可感知错误不能被Host异常遮蔽');
  assert.equal(view.nodes().find(node => node.type === 'SearchInput').props.value, '工业网关');
  failing = false; await view.click('重新读取'); await expectEventually(view, () => !view.text().includes('目录已更新，请重新读取后核对。'), '重试完成');
  assert.equal(queries.at(-1), '工业网关'); assert.deepEqual(platform.state.catalogSetting, previous);
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('商机新建与管理动作进入完整页面，Tab 不嵌入编辑器', async t => {
  const requests = [];
  const guest = createGuestRuntime(fixture.modules.client.createClientApp, () => {}, { invokeHost: async (operation, input) => { requests.push({ operation, input }); return null; } });
  await guest.trigger('opportunity-new-quote', { object: 'opportunities', recordId: 'opp_1' }, 'new-from-opportunity');
  await guest.trigger('opportunity-manage-quotes', { object: 'opportunities', recordId: 'opp_1' }, 'manage-from-opportunity');
  assert.deepEqual(requests, [
    { operation: 'navigate', input: { destination: { kind: 'app-page', pageSlug: 'quotation', params: { opportunityId: 'opp_1', intent: 'new' } } } },
    { operation: 'navigate', input: { destination: { kind: 'app-page', pageSlug: 'quotation', params: { opportunityId: 'opp_1' } } } },
  ]);
  const tab = guestView({}, 'opportunity-quotes', { object: 'opportunities', recordId: 'opp_1' });
  t.after(tab.dispose); await tab.ready();
  assert.equal(tab.button('新建报价'), undefined); assert.equal(tab.button('保存为新版本'), undefined);
  assert.ok(tab.button('重新加载')); assert.equal(tab.faults.length, 0);
});

test('商机 Tab 从真实已保存记录只读客户件，返回列表且不暴露内部备注', async t => {
  const { platform } = await workspaceView(t);
  const saved = await dispatch('save', { input: { ...defaultInput(), commercialReview: domain.reviewBasis(defaultInput()) }, sourceId: '', opportunityId: 'opp_1', opportunityName: '智能产线采购', operationKey: crypto.randomUUID(), savedAt: '2026-10-11T08:00:00.000Z' });
  let fail = false, wrongScope = false;
  const tab = guestView({ invokeServerFunction: async (entryKey, args) => { if (fail) throw new Error('报价服务暂时无法连接，请稍后重试。'); const result = await fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }); return wrongScope && args[0].action === 'load' ? { ...result, version: { ...result.version, opportunityId: 'opp_2' } } : result; } }, 'opportunity-quotes', { object: 'opportunities', recordId: 'opp_1' });
  t.after(tab.dispose); await tab.ready();
  assert.ok(tab.text().includes('预算报价')); assert.ok(tab.text().includes('¥226.00'));
  fail = true; await tab.click('刷新报价'); assert.ok(tab.text().includes('报价读取未完成')); assert.ok(tab.text().includes('预算报价'));
  fail = false; await tab.click('查看报价 预算报价');
  assert.ok(tab.text().includes('报价预览')); assert.equal(tab.text().includes('仅内部可见'), false);
  assert.equal(tab.button('保存为新版本'), undefined); assert.equal(tab.button('方案比较'), undefined);
  await tab.click('返回报价列表'); assert.ok(tab.button('查看报价 预算报价')); assert.equal(platform.state.records.length, 1);
  wrongScope = true;
  await tab.click('查看报价 预算报价'); assert.ok(tab.text().includes('该报价不属于当前商机')); assert.equal(tab.button('返回报价列表'), undefined);
  assert.equal(tab.faults.length, 0); assert.ok(saved.version.recordId);
});

test('SDK Form 提交使用 Host 最新值，订阅尚未更新也不保存旧数量', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  assert.ok(view.text().includes('¥218,090.00'));
  await acknowledge(view); await view.submitLatest(saveName(view), 'M2 智能加工主设备数量', '3');
  assert.equal(platform.state.records[0].values.quote_total_cents, '30849000');
  const saved = JSON.parse(platform.state.files[0].content);
  assert.equal(saved.input.lines[0].quantity, '3');
  assert.ok(saved.input.lines.every(line => line.catalogItemId));
  assert.equal(view.nodes().some(node => ['input', 'select', 'textarea'].includes(node.type)), false);
  assert.equal(view.faults.length, 0);
});

test('SDK FieldArray 删除中间行仍保留其他行身份、目录来源与付款值', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  await view.click('删除 标准配套组件包'); await view.change('现场安装与调试数量', '2');
  await view.click('付款计划'); await view.click('删除付款节点 2'); await view.change('付款比例 1', '90');
  await acknowledge(view); await view.click(saveName(view));
  const saved = JSON.parse(platform.state.files[0].content).input;
  assert.deepEqual(saved.lines.map(line => line.name), ['M2 智能加工主设备', '现场安装与调试', '运输及保险']);
  assert.equal(saved.lines[1].quantity, '2'); assert.ok(saved.lines[1].catalogItemId);
  assert.deepEqual(saved.payments.map(item => item.percent), ['90', '10']);
  assert.equal(view.faults.length, 0);
});

test('新目录超过旧50项上限仍走真实分页窗口，旧免费规则保持兼容', async t => {
  const entries = Array.from({ length: 151 }, (_, index) => ({ recordId: `entry_${index}`, productId: `product_${index}`, revision: 1, enabled: true, item: { ...sampleCatalog().items[0], code: `PAGE-${index + 1}`, line: { ...sampleCatalog().items[0].line, id: `line_${index}`, name: `分页产品 ${index + 1}` } } }));
  const calls = [];
  const { platform, view } = await workspaceView(t, true, false, { intent: 'records' }, false, async request => {
    if (request.action === 'state') return { binding: { state: 'active' }, userAuthorizationReady: true };
    if (request.action === 'review') return null;
    if (request.action === 'page') { calls.push(request.payload); return request.payload.cursor ? { items: entries.slice(100), nextCursor: null } : { items: entries.slice(0, 100), nextCursor: 'page-2' }; }
  });
  const old = sampleCatalog(); old.items[0].line.price = '0'; old.items[0].free = true;
  await dispatch('saveCatalog', { catalog: old, expectedRevision: platform.state.catalogSetting.revision });
  await view.click('产品与服务'); await expectEventually(view, () => view.nodes().some(node => node.type === 'DataTable'), '目录窗口加载');
  const table = () => view.nodes().find(node => node.type === 'DataTable' && node.props.label === '企业产品与服务目录');
  assert.equal(table().props.model.count, 100); assert.equal(table().props.model.hasNext, true);
  assert.ok(view.nodes().filter(node => node.type === 'DataTableItem').length <= 30, '默认只挂载窗口，不展开100项');
  const current = table(); await view.dispatch(current.props.onAction.callbackId, [{ type: 'page', value: 2, sequence: 1, revision: current.props.model.revision }]);
  await expectEventually(view, () => table().props.model.page === 2 && table().props.model.count === 51, '第二页实际读取');
  assert.equal(calls.at(-1).cursor, 'page-2'); assert.equal(table().props.model.hasNext, false);
  assert.ok(view.regionText('企业目录与变更核对').includes('分页产品 101'));
  assert.equal(view.visibleButton('维护目录'), false); assert.equal(view.visibleButton('新增目录项'), false);
  assert.equal(platform.state.catalogSetting.value.items[0].line.price, '0'); assert.equal(platform.state.catalogSetting.value.items[0].free, true);
  assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('SDK 比较候选刷新后失效仍可编辑，不向 FilterSelect 传不在候选中的值', async t => {
  const { platform, view } = await workspaceView(t); await start(view); await acknowledge(view); await view.click(saveName(view));
  await view.change('M2 智能加工主设备数量', '3'); await view.click('方案比较'); await view.change('比较基准', platform.state.records[0].recordId);
  platform.state.records[0].values.quote_state = 'pending'; await view.click('刷新历史报价');
  assert.equal(view.field('比较基准').value, 'choose-baseline'); assert.equal(view.button('载入比较基准').props.disabled, true);
  await view.click('编辑报价'); assert.equal(view.field('M2 智能加工主设备数量').value, '3'); assert.equal(view.faults.length, 0);
});

test('SDK 表单正在提交时显式禁用内部动作，避免 ShadowDOM 越过外层 fieldset', async t => {
  const { view } = await workspaceView(t); await start(view);
  await view.click('商机与客户');
  const owner = [...view.forms.values()].find(form => form.fields.lines);
  owner.submitting = true; owner.revision++; await view.ready();
  for (const label of ['付款计划', '交付条款', '更新客户抬头', '添加产品／服务', '添加临时明细', '报价预览', '方案比较', saveName(view)]) assert.equal(view.button(label).props.disabled, true, label);
  assert.equal(view.field('M2 智能加工主设备数量').node.props.disabled, true);
  owner.submitting = false; owner.revision++; await view.ready(); await view.click('付款计划');
  assert.ok(view.field('付款触发条件 1')); assert.equal(view.faults.length, 0);
});

for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`目录默认 ${mode} 分类，全部目录可跨类选入且保存来源快照`, async t => {
  const { platform, view } = await workspaceView(t);
  await start(view, mode, false); await view.click('添加产品／服务');
  assert.equal(view.nodes().find(node => node.type === 'FilterSelect' && node.props.label === '目录分类').props.value, mode);
  const other = sampleCatalog().items.find(item => item.mode !== mode);
  assert.equal(view.field(`选择 ${other.line.name}`), undefined);
  await view.selectFilter('目录分类', 'all');
  assert.ok(view.field(`选择 ${other.line.name}`));
  await view.change(`选择 ${other.line.name}`, true); await view.click('加入报价（1）');
  await view.click('交付条款'); await view.change('交付安排', '按确认范围交付');
  await acknowledge(view); await view.click(saveName(view));
  const saved = JSON.parse(platform.state.files[0].content);
  assert.equal(saved.input.lines[0].catalogItemId, other.line.id);
  assert.equal(saved.input.lines[0].price, other.line.price);
  assert.equal(saved.input.lines[0].kind, other.line.kind);
  assert.equal(view.faults.length, 0);
});

for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} 全局试算选品、改价与预览零业务写入，关联商机后保留输入正式保存`, async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  platform.state.calls.length = 0;
  const names = { equipment: '设备报价', distribution: '分销报价', project: '项目报价', recurring: '周期报价' };
  await view.click('手动录入'); await view.click(`开始${{ equipment: '设备产品', distribution: '分销批发', project: '项目服务', recurring: '周期服务' }[mode]}报价`); assert.equal(view.button('开始试算'), undefined); assert.ok(view.button('添加产品／服务'));
  await view.click('添加产品／服务');
  const product = sampleCatalog().items.find(item => item.mode === mode);
  await view.change(`选择 ${product.line.name}`, true); await view.click('加入报价（1）');
  await view.change(`${product.line.name}单价`, '250');
  assert.equal(view.button('保存报价'), undefined);
  assert.equal((await dispatch('draftGet')).opportunityId, '', '关联前只保留试算草稿');
  assert.ok(view.text().includes('关联商机后可保存正式报价'));
  await view.click('报价预览'); assert.ok(view.nodes().some(node => node.props['aria-label'] === '客户报价件'));
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(platform.state.calls.filter(call => call.method !== 'GET' && !(call.method === 'POST' && call.path.endsWith('/records/query'))).length, 0);
  if (view.dialogCount()) await view.click('返回编辑报价'); await view.click('关联商机');
  await view.selectFilter('查找关联商机', '智能'); for (let wait = 0; wait < 80 && !view.button('关联 智能产线采购'); wait++) { await delay(10); await view.ready(); } assert.ok(view.button('关联 智能产线采购'), `${view.text()} ${JSON.stringify(view.faults)}`); await view.click('关联 智能产线采购');
  assert.ok(view.text().includes('启明制造股份有限公司')); assert.equal(view.button('取消选择'), undefined);
  assert.equal(view.field(`${product.line.name}单价`).value, '250');
  assert.ok(view.button('补充交付安排')); await view.click('补充交付安排');
  await view.click('交付条款'); await view.change('交付安排', '按确认范围交付'); await acknowledge(view); await view.click(saveName(view));
  assert.equal(platform.state.records.length, 1); assert.equal(platform.state.files.length, 1);
  const saved = JSON.parse(platform.state.files[0].content); assert.equal(saved.input.lines[0].price, '250'); assert.equal(saved.input.lines[0].catalogItemId, product.line.id);
  assert.equal(platform.state.records[0].values.quote_opportunity_id, 'opp_1');
  await reopen(view); await view.click('报价预览'); assert.ok(view.text().includes('已保存版本')); assert.ok(view.text().includes('启明制造股份有限公司'));
  await view.click('返回编辑报价'); assert.equal(view.field(`${product.line.name}单价`).value, '250');
  await view.click('添加产品／服务'); assert.equal(view.field('目录分类').value, mode); await view.click('取消');
  assert.equal(view.faults.length, 0);
});

for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} 批量选品跨筛选保留选择，取消零变更，确认独立来源与重复选择`, async t => {
  const { platform, view } = await workspaceView(t);
  await start(view, mode, false);
  const first = sampleCatalog().items.find(item => item.mode === mode), other = sampleCatalog().items.find(item => item.mode !== mode);
  await view.click('添加产品／服务'); await view.change(`选择 ${first.line.name}`, true);
  await view.selectFilter('目录分类', 'all'); await view.change(`选择 ${other.line.name}`, true);
  await view.selectFilter('搜索产品或服务', '不匹配的关键词');
  assert.ok(view.button('加入报价（2）')); assert.equal(view.field(`${first.line.name}数量`), undefined);
  await view.click('查看已选（2）'); assert.equal(view.field(`选择 ${first.line.name}`).value, true); assert.equal(view.field(`选择 ${other.line.name}`).value, true);
  await view.click('取消'); assert.equal(view.field(`${first.line.name}数量`), undefined);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  await view.click('添加产品／服务'); assert.equal(view.field(`选择 ${first.line.name}`).value, false);
  await view.change(`选择 ${first.line.name}`, true); await view.selectFilter('目录分类', 'all'); await view.change(`选择 ${other.line.name}`, true); await view.click('加入报价（2）'); await view.linesReady(2);
  assert.equal(view.field(`${first.line.name}数量`).value, first.line.quantity); assert.equal(view.field(`${other.line.name}单价`).value, other.line.price);
  await view.change(`${first.line.name}单价`, '123');
  await view.click('添加产品／服务'); assert.ok(view.text().includes('报价中已有')); assert.equal(view.field(`新增独立明细 ${first.line.name}`).value, false);
  await view.change(`新增独立明细 ${first.line.name}`, true); await view.click('加入报价（1）'); await view.linesReady(3);
  const rows = [...view.forms.values()].find(form => form.fields.lines)?.values.lines;
  assert.equal(rows.length, 3); assert.equal(new Set(rows.map(line => line.id)).size, 3); assert.equal(rows.find(line => line.name === first.line.name).price, '123'); assert.equal(rows[2].price, first.line.price);
  await view.click('交付条款'); await view.change('交付安排', '按确认范围交付'); await acknowledge(view); await view.click(saveName(view));
  const saved = JSON.parse(platform.state.files[0].content);
  assert.deepEqual(saved.input.lines.map(line => line.catalogItemId), [...sampleCatalog().items.filter(item => [first.line.id, other.line.id].includes(item.line.id)).map(item => item.line.id), first.line.id]); assert.equal(view.faults.length, 0);
});

test('批量目录币种与20行上限在选择和提交两处防御', async t => {
  const { view } = await workspaceView(t);
  await start(view, 'equipment', false);
  for (let i = 0; i < 19; i++) await view.click('添加临时明细');
  await view.click('添加产品／服务');
  const products = sampleCatalog().items.filter(item => item.mode === 'equipment');
  await view.change(`选择 ${products[0].line.name}`, true);
  assert.equal(view.field(`选择 ${products[1].line.name}`).node.props.disabled, true);
  await view.change(`选择 ${products[1].line.name}`, true); // 攻击：绕过禁用控件直接提交 Host 值。
  assert.equal(view.button('加入报价（2）').props.disabled, true);
  await view.change(`选择 ${products[1].line.name}`, false); await view.click('加入报价（1）');
  assert.equal([...view.forms.values()].find(form => form.fields.lines).values.lines.length, 20);
  await view.change('币种', 'USD'); await view.click('添加产品／服务');
  assert.equal(view.field(`新增独立明细 ${products[0].line.name}`).node.props.disabled, true);
  assert.ok(view.text().includes('币种不一致')); await view.click('取消'); assert.equal(view.faults.length, 0);
});

test('批量追加中途失败保留成功行，重新选品只加入剩余项且保存来源正确', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'equipment', false);
  const products = sampleCatalog().items.filter(item => item.mode === 'equipment').slice(0, 2);
  await view.click('添加产品／服务'); for (const item of products) await view.change(`选择 ${item.line.name}`, true);
  view.failAppendAfter(2); await view.click('加入报价（2）');
  let rows = [...view.forms.values()].find(form => form.fields.lines).values.lines;
  assert.equal(rows.length, 1); assert.ok(view.text().includes('本次明细加入失败')); assert.equal(platform.state.records.length, 0);
  await view.click('添加产品／服务'); assert.ok(view.field(`新增独立明细 ${products[0].line.name}`));
  await view.change(`选择 ${products[1].line.name}`, true); await view.click('加入报价（1）');
  rows = [...view.forms.values()].find(form => form.fields.lines).values.lines; assert.equal(rows.length, 2);
  await view.click('交付条款'); await view.change('交付安排', '按确认范围交付'); await acknowledge(view); await view.click(saveName(view));
  assert.deepEqual(JSON.parse(platform.state.files[0].content).input.lines.map(line => line.catalogItemId), products.map(item => item.line.id)); assert.equal(view.faults.length, 0);
});


test('按需手动录入保留取消替换的草稿，确认替换进入所选模式', async t => {
  const { view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加临时明细'); await view.change('新增明细名称', '待核对的设备');
  await view.click('返回报价单'); view.confirm(false); await view.click('手动录入'); await view.click('开始项目服务报价');
  await view.click('报价记录'); assert.ok(view.button('继续编辑')); await view.click('继续编辑'); await openEditorFields(view); assert.equal(view.field('待核对的设备数量').value, '1');
  await view.click('返回报价单'); view.confirm(true); await view.click('手动录入'); await view.click('开始周期服务报价'); await view.ready();
  assert.equal(view.field('方案名称').value, '周期服务报价'); assert.equal(view.field('待核对的设备数量'), undefined); assert.equal(view.button('开始试算'), undefined);
  assert.equal(view.faults.length, 0);
});


test('商机搜索清空不留旧候选，关联失败保留试算输入，更新抬头同步商机名称', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.click('添加产品／服务');
  const product = sampleCatalog().items.find(item => item.mode === 'equipment');
  await view.change(`选择 ${product.line.name}`, true); await view.click('加入报价（1）');
  await view.change(`${product.line.name}单价`, '777'); await view.click('报价预览');
  if (view.dialogCount()) await view.click('返回编辑报价'); await view.click('关联商机'); await view.selectFilter('查找关联商机', '智能');
  assert.ok(view.button('关联 智能产线采购')); await view.selectFilter('查找关联商机', '');
  assert.equal(view.button('关联 智能产线采购'), undefined);
  await view.selectFilter('查找关联商机', '智能'); platform.state.accountReadable = false;
  await view.click('关联 智能产线采购'); assert.ok(view.button('取消选择')); assert.equal(view.button('保存报价')?.props.disabled ?? true, true);
  assert.equal(view.field(`${product.line.name}单价`).value, '777');
  platform.state.accountReadable = true; await view.click('关联 智能产线采购');
  platform.state.opportunity.displayLabel = '更新后的采购商机'; await view.click('商机与客户'); await view.click('更新客户抬头');
  assert.ok(view.text().includes('更新后的采购商机'));
  await view.click('补充交付安排'); await view.change('交付安排', '双方确认后交付'); await acknowledge(view); await view.click('保存报价');
  assert.equal(platform.state.records[0].values.quote_opportunity_name, '更新后的采购商机'); assert.equal(view.faults.length, 0);
});


for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} 场景模板真实 Guest 试算、付款纠错、关联保存及模式读回`, async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  const { sceneTemplates } = await loadDomain('src/domain/templates.ts');
  const template = sceneTemplates.find(item => item.mode === mode);
  const catalog = sampleCatalog();
  const product = catalog.items.find(item => item.mode === mode);
  await dispatch('saveCatalog', { catalog: { ...catalog, confirmed: true, templateBindings: [{ templateId: template.id, catalogIds: [product.line.id] }] }, expectedRevision: 1 });
  await view.click('刷新报价');
  const { presetLabels } = await loadDomain('src/domain/presets.ts');
  await view.click('模板库'); await view.click(`查看${presetLabels[mode]}模板`); await view.ready();
  assert.equal(view.nodes().filter(node => String(node.props['aria-label'] ?? '').startsWith('使用模板 ')).length, 2);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  await view.click(`使用模板 ${template.name}`);
  await expectEventually(view, async () => { await openEditorFields(view); return !!view.field('方案名称'); }, '模板采用后完整编辑表单应就绪');
  assert.ok(view.field('方案名称'), JSON.stringify(view.faults) + view.text()); assert.equal(view.field('方案名称').value, template.name);
  assert.ok(view.field(`${product.line.name}单价`), JSON.stringify(platform.state.catalogSetting) + view.text() + JSON.stringify(view.faults)); assert.equal(view.field(`${product.line.name}单价`).value, product.line.price);
  await view.click('付款计划');
  if (mode === 'recurring') { await view.click('报价明细'); await view.change('合同周期（月）', '0'); } else await view.change('付款比例 1', '1');
  assert.ok(view.text().includes(mode === 'recurring' ? '合同周期' : '付款比例合计须为 100%'));
  if (mode !== 'recurring') await view.click('报价预览');
  assert.ok(view.text().includes(mode === 'recurring' ? '合同周期' : '付款比例合计须为 100%'));
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(view.dialogCount(), 0); await view.click('付款计划');
  const { newQuote } = await loadDomain('src/domain/presets.ts');
  if (mode === 'recurring') { await view.click('报价明细'); await view.change('合同周期（月）', '12'); } else await view.change('付款比例 1', template.payments?.[0].percent ?? newQuote(mode).payments[0].percent);
  if (view.dialogCount()) await view.click('返回编辑报价'); await view.click('关联商机');
  await view.selectFilter('查找关联商机', '智能');
  for (let wait = 0; wait < 80 && !view.button('关联 智能产线采购'); wait++) { await delay(10); await view.ready(); }
  await view.click('关联 智能产线采购'); await acknowledge(view); await view.click(saveName(view));
  assert.ok(platform.state.files[0], `正式保存应完成附件写入：${view.text()}`);
  const saved = JSON.parse(platform.state.files[0].content);
  assert.equal(saved.input.mode, mode); assert.equal(saved.input.templateId, template.id);
  assert.equal(saved.input.exclusions, template.exclusions);
  assert.equal(saved.input.lines[0].catalogItemId, product.line.id);
  assert.equal(platform.state.records.length, 1);
  await reopen(view); await view.click('报价预览');
  assert.ok(view.text().includes(template.exclusions));
  if (template.deliverables) assert.ok(view.text().includes(template.deliverables));
  if (template.acceptance) assert.ok(view.text().includes(template.acceptance));
  assert.equal(view.faults.length, 0);
});

test('模板组合管理员 SDK 编辑、取消保护、CAS 冲突保留输入与非管理员拒绝', async t => {
  const { platform, view } = await workspaceView(t);
  const catalog = sampleCatalog(); const product = catalog.items.find(item => item.mode === 'equipment');
  await view.click('报价设置'); await view.ready();
  await view.change('模板产品或服务 1', product.line.id);
  await view.click('移除组合项目 2'); await view.ready();
  view.confirm(false); await view.selectFilter('配置场景模板', 'equipment-install');
  assert.equal(view.field('配置场景模板').value, 'equipment-supply');
  await view.click('保存模板组合'); await view.ready();
  assert.deepEqual(platform.state.catalogSetting.value.templateBindings, [{ templateId: 'equipment-supply', catalogIds: [product.line.id] }]);
  await view.change('模板产品或服务 1', catalog.items[1].line.id);
  platform.state.catalogSetting.revision++;
  await view.click('保存模板组合');
  assert.equal(view.field('模板产品或服务 1').value, catalog.items[1].line.id);
  assert.ok(view.text().includes('目录已被其他管理员修改'));
  platform.state.admin = false;
  await assert.rejects(() => dispatch('saveCatalog', { catalog: { ...catalog, confirmed: true, templateBindings: [] }, expectedRevision: platform.state.catalogSetting.revision }), /workspace_admin_required/);
  assert.equal(view.faults.length, 0);
});

for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} SDK预览弹窗保留编辑实例、当前价格及关闭后原输入，零业务写入`, async t => {
  const { platform, view } = await workspaceView(t); await start(view, mode);
  const owner = [...view.forms.values()].find(form => form.fields.lines);
  const first = owner.values.lines[0];
  await view.change(`${first.name}单价`, '1234.5678');
  const before = { records: platform.state.records.length, files: platform.state.files.length };
  await view.click('报价预览');
  assert.equal(view.dialogCount(), 1);
  const { calculateLineAmount, formatMoney } = await loadDomain('src/domain/quote.ts');
  assert.ok(view.dialogText().includes(formatMoney(calculateLineAmount({ ...presetQuote(mode).lines.find(line => line.name === first.name), ...first, price: '1234.5678' }, owner.values.volumeMode).net, owner.values.currency)));
  assert.equal(view.dialogText().includes('内部底价'), false);
  assert.equal([...view.forms.values()].find(form => form.fields.lines), owner);
  await view.click('返回编辑报价'); await view.ready();
  assert.equal(view.dialogCount(), 0);
  assert.equal(view.field(`${first.name}单价`).value, '1234.5678');
  assert.equal(platform.state.records.length, before.records); assert.equal(platform.state.files.length, before.files);
  await view.change(`${first.name}数量`, '0.'); await view.click('报价预览');
  assert.equal(view.dialogCount(), 0); assert.equal(view.field(`${first.name}数量`).value, '0.');
});


test('真实 Guest callback 只产生建议，确认后填入当前 Form；重复与过期建议不写报价', async t => {
  const {platform,view}=await workspaceView(t);await start(view,'project',false);
  const identity={eventId:'run:1',conversationId:'conv',turnId:'turn',executionId:'run'};
  const patch={tax:'6',lines:[{name:'实施',description:'',unit:'天',quantity:'3',price:'2000'},{name:'培训',description:'',unit:'天',quantity:'2',price:'1500'}]};
  const result=await fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:fixture.bundle.manifest.agents.find(agent=>agent.key==='quote-assistant').tools.find(tool=>tool.key==='suggest-quote').entry,input:{...patch,basis:await readBasis(view)}});
  await view.conversationEvent('onTurnStarted',identity);
  await view.conversationEvent('onToolCall',{...identity,eventId:'run:2',toolCallId:'tool',tool:{kind:'app',key:'suggest-quote',name:'填写建议'},phase:'succeeded',result});
  await view.conversationEvent('onTurnFinished',{...identity,eventId:'run:3',status:'completed'});
  assert.equal(view.field('实施数量'),undefined);assert.equal(platform.state.records.length,0);
  await view.click('接受全部修订');
  await expectEventually(view, () => view.field('实施数量')?.value === '3', '新增建议采用应完成');
  assert.equal(view.field('实施数量').value,'3');assert.equal(view.field('培训单价').value,'1500');assert.equal(view.field('税率 %').value,'6');
  assert.ok(view.text().includes('9,540.00'));assert.equal(platform.state.records.length,0);
  assert.ok(view.nodes().some(node => node.type === 'ConversationComposer'), '同一助手可直接继续讨论');
  assert.equal(view.button('接受所选修订'),undefined);
  assert.ok(!view.text().includes('已填入当前草稿'));
  assert.equal(view.faults.length,0);
  await view.conversationEvent('onTurnStarted',identity);
  await view.change('方案名称','手工修订');
  await view.conversationEvent('onToolCall',{...identity,toolCallId:'tool-two',tool:{kind:'app',key:'suggest-quote',name:'填写建议'},phase:'succeeded',result:{title:'旧建议'}});
  await view.conversationEvent('onTurnFinished',{...identity,status:'completed'});
  assert.equal(view.button('接受所选修订').props.disabled,true);assert.equal(view.field('方案名称').value,'手工修订');assert.equal(platform.state.records.length,0);
});


test('分层审阅保留完整候选价格，展开与收起不采用或丢失分组选择', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const identity = { eventId: 'focused:1', conversationId: 'focused', executionId: 'focused', turnId: 'focused' };
  await view.conversationEvent('onTurnStarted', identity);
  const patch = { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '4' }], note: '本轮不采用的说明' };
  const result = await agentTool('suggest-quote', patch);
  await view.conversationEvent('onToolCall', { ...identity, toolCallId: 'focused-tool', tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...identity, status: 'completed' });
  await view.click('选择修订');
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  assert.equal(view.button('接受所选修订').props.disabled, true);
  const fullAmount = domain.formatMoney(domain.calculateDraftPricing({ ...before.input, lines: before.input.lines.map(item => item.id === line.id ? { ...item, quantity: '4' } : item) }).total, before.input.currency);
  assert.ok(view.regionText('当前报价结果').includes(fullAmount));
  assert.ok(view.regionText('当前报价结果').includes(domain.formatMoney(domain.calculateDraftPricing(before.input).total, before.input.currency)));
  await view.click('完整修改预览');
  assert.equal(view.dialogCount(), 1); assert.ok(view.dialogText().includes(fullAmount));
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('返回方案审阅');
  await view.selectChange('接受报价明细与周期', true);
  await view.click('收起选择'); await view.click('修改选择');
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, true);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '4', '分层审阅采用应完成');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '4');
  assert.equal((await dispatch('draftGet')).input.note, before.input.note);
  await view.click('撤销明细操作');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(view.faults.length, 0);
});

test('方案区保留候选不修改输入，讨论与方案切换保留原会话和表单', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project', false);
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const form = [...view.forms.values()].find(form => form.fields.lines), before = structuredClone(form.values);
  const identity = { eventId: 'keep:1', conversationId: 'keep', executionId: 'keep', turnId: 'keep' };
  await view.conversationEvent('onTurnStarted', identity);
  await view.conversationEvent('onToolCall', { ...identity, toolCallId: 'keep-tool', tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result: { title: '建议方案名称' } });
  await view.conversationEvent('onTurnFinished', { ...identity, status: 'completed' });
  assert.ok(view.text().includes('建议方案名称'));
  await view.click('保留原方案');
  assert.deepEqual(form.values, before); assert.equal(view.button('接受所选修订'), undefined);
  await view.click('收起助手'); await view.click('打开助手');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal([...view.forms.values()].find(item => item.fields.lines), form);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('报价检查留在对话并独立打开详情，不进入报价文档或写草稿，过期仍可只读回看', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const id = root().id, form = [...view.forms.values()].find(form => form.fields.lines), before = structuredClone(form.values);
  const event = { eventId: 'checks:1', conversationId: 'checks', executionId: 'checks', turnId: 'checks' };
  await view.conversationEvent('onTurnStarted', event);
  const draftBefore = taskIdentity(await dispatch('draftGet'));
  const result = { basis: await readBasis(view), checks: [
    { label: '接口', status: 'conflict', detail: '目录范围与需求不同', source: '客户与目录' },
    { label: '验收', status: 'pending', detail: '尚无验收标准', source: '客户待提供' },
    { label: '价格', status: 'pass', detail: '保持已有价格', source: '当前报价' },
  ] };
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'checks-tool', tool: { kind: 'app', key: 'suggest-quote', name: '检查' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.equal(view.regionText('当前报价结果').includes('本轮检查'), false, '检查摘要不能插入报价文档');
  for (const detail of ['目录范围与需求不同', '尚无验收标准', '保持已有价格']) assert.equal(view.regionText('当前报价结果').includes(detail), false);
  await view.click('查看检查结果');
  assert.equal(view.dialogCount(), 1);
  for (const detail of ['目录范围与需求不同', '尚无验收标准', '保持已有价格', '客户与目录', '待确认', '存在冲突']) assert.ok(view.dialogText().includes(detail), detail);
  assert.equal(view.dialogText().includes('接受所选修订'), false);
  await view.click('返回对话'); assert.equal(view.dialogCount(), 0); assert.equal(root().id, id); assert.deepEqual(form.values, before);
  assert.deepEqual(taskIdentity(await dispatch('draftGet')), draftBefore, '检查与查看详情不能写入工作草稿');
  const messages = view.nodes().find(node => node.type === 'ConversationMessages');
  await view.dispatch(messages.props.onToolViews.callbackId, [[{ messageId: event.conversationId, toolCallId: 'checks-tool', tool: { kind: 'app', key: 'suggest-quote', name: '检查' }, result, turnContext: (await view.prepareTurn()).context, references: [], readOnly: true }]]);
  await view.click('查看检查结果'); assert.ok(view.dialogText().includes('历史检查，仅供查看')); assert.equal(view.button('接受所选修订'), undefined);
  await view.click('返回对话'); assert.deepEqual(taskIdentity(await dispatch('draftGet')), draftBefore);
  await view.change(`${form.values.lines[0].name}数量`, '2.');
  await view.click('查看检查结果');
  assert.ok(view.dialogText().includes('历史检查')); assert.ok(view.dialogText().includes('目录范围与需求不同'));
  await view.click('返回对话'); assert.equal(root().id, id); assert.equal(view.field(`${form.values.lines[0].name}数量`).value, '2.');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('采用反馈随当前草稿更新失效，撤销后不再显示旧采用结果', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const form = [...view.forms.values()].find(form => form.fields.lines), line = form.values.lines[0], quantity = line.quantity;
  const event = { eventId: 'feedback:1', conversationId: 'feedback', executionId: 'feedback', turnId: 'feedback' };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'feedback-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result: { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '2.5' }] } });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('接受全部修订'); await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '2.5' && view.text().includes('已采用调整，草稿已更新。'), '采用回执在异步写入和原位更新完成后显示');
  await view.click('撤销明细操作'); assert.equal(view.field(`${line.name}数量`).value, quantity);
  assert.equal(view.text().includes('已采用调整，草稿已更新。'), false);
  await view.change(`${line.name}数量`, '2.5'); assert.equal(view.text().includes('已采用调整，草稿已更新。'), false);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('收起讨论后可从导航直接重开，审阅入口保留同一会话、表单与未采用结果', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project', false);
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const identity = root().id, form = [...view.forms.values()].find(form => form.fields.lines), before = structuredClone(form.values);
  const visible = type => {
    let node = view.nodes().find(node => node.type === type); if (!node) return false;
    while (node) { if (node.props.style?.display === 'none') return false; const id = node.id; node = view.nodes().find(parent => parent.children.includes(id)); }
    return true;
  };
  await expectEventually(view, () => visible('ConversationMessages'), '默认并排应直接显示讨论');
  await view.click('收起助手'); await expectEventually(view, () => !visible('ConversationMessages'), '当前方案应在异步切换完成后显示');
  await view.click('打开助手'); await expectEventually(view, () => visible('ConversationMessages'), '讨论视图应在异步切换完成后显示');
  const event = { eventId: 'review:1', conversationId: 'review', executionId: 'review', turnId: 'review' };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'review-tool', tool: { kind: 'app', key: 'suggest-quote', name: '建议' }, phase: 'succeeded', result: { title: '待审阅名称', basis: await readBasis(view), matches: [{ catalogItemId: 'equipment_m2', reason: '目录核对', source: '设备目录', uncertainty: '' }] } });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('查看本轮调整'); await view.click('收起助手'); await expectEventually(view, () => !visible('ConversationMessages'), '收起应只隐藏助手');
  assert.ok(view.text().includes('¥80,000.00'), '目录单价80000元不能被当作800元；候选金额单位与目录一致');
  assert.ok(view.button('接受所选修订')); assert.deepEqual(form.values, before);
  await view.click('打开助手'); await expectEventually(view, () => visible('ConversationMessages'), '讨论视图应在异步切换完成后显示'); assert.equal(root().id, identity);
  assert.equal([...view.forms.values()].find(item => item.fields.lines), form);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('同方案保存及历史重开沿用草稿对话分区，新建另一方案隔离且旧候选失效', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const draft = root(); assert.ok(draft);
  await view.click('收起助手');
  assert.equal(root().id, draft.id);
  await view.click('打开助手'); assert.equal(root().id, draft.id);
  await view.click('客户版预览'); assert.equal(root().id, draft.id);
  await view.click('返回编辑报价'); assert.equal(root().id, draft.id);
  await acknowledge(view); await view.click(saveName(view)); await view.ready();
  const a = platform.state.records[0].recordId;
  assert.equal(root().props.scenario, draft.props.scenario); assert.equal(root().id, draft.id);
  assert.equal(JSON.parse(platform.state.files[0].content).conversationScenario, draft.props.scenario);
  await view.conversationEvent('onTurnStarted', {eventId:'a:1',conversationId:'a',executionId:'a',turnId:'a'});
  await view.conversationEvent('onToolCall', {eventId:'a:2',conversationId:'a',executionId:'a',turnId:'a',toolCallId:'suggestion',tool:{kind:'app',key:'suggest-quote',name:'建议'},phase:'succeeded',result:{title:'A的填写建议'}});
  await view.conversationEvent('onTurnFinished', {eventId:'a:3',conversationId:'a',executionId:'a',turnId:'a',status:'completed'});
  assert.ok(view.button('接受所选修订'));
  await view.change('方案名称','B方案');
  assert.equal(view.button(saveName(view)).props.disabled, true, '未处理的旧建议需要明确放弃后才能保存');
  await view.click('保留原方案'); await acknowledge(view); await view.click(saveName(view)); await view.ready();
  const b = platform.state.records[1].recordId;
  assert.equal(root().props.scenario, draft.props.scenario); assert.equal(root().id, draft.id); assert.equal(view.button('接受所选修订'), undefined);
  await view.conversationEvent('onToolCall', {eventId:'a:late',conversationId:'a',executionId:'a',turnId:'a',toolCallId:'late',tool:{kind:'app',key:'suggest-quote',name:'建议'},phase:'succeeded',result:{title:'旧版本迟到建议'}});
  assert.equal(view.button('接受所选修订'), undefined);
  await view.click('返回报价单');
  await expectEventually(view, () => view.buttons('打开报价').length === 2, '已保存版本列表应加载完成');
  const open = view.buttons('打开报价');
  assert.equal(open.length, 2);
  // 已有首页按时间倒序，分别从真实按钮回调打开两份版本。
  const choose = async index => {
    await expectEventually(view, () => view.buttons('打开报价').length > index, '历史版本列表应加载完成');
    const buttons = view.buttons('打开报价');
    await view.dispatch(buttons[index].props.onClick.callbackId); await view.ready();
    await expectEventually(view, () => !!root(), '历史报价应打开完成');
  };
  await choose(1); assert.equal(root().props.scenario, draft.props.scenario);
  await view.click('返回报价单'); await choose(0); assert.equal(root().props.scenario, draft.props.scenario);
  await view.click('返回报价单'); await start(view);
  assert.notEqual(root().props.scenario, draft.props.scenario); assert.notEqual(root().id, draft.id);
  assert.equal(view.faults.length, 0);
});

test('已保存设备报价后新建项目，首次Root和后续每次投影都只使用新方案背景', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  await view.change('方案名称', '旧设备 A'); await acknowledge(view); await view.click(saveName(view));
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const previous = root();
  await view.click('返回报价单'); await start(view, 'project', false);
  const project = root();
  assert.notEqual(project.props.scenario, previous.props.scenario);
  const expected = { mode: 'project', currency: 'CNY', title: '项目服务报价', initialLineCount: 0 };
  assert.deepEqual(contextSummary(project.props.context), expected);
  for (const state of view.conversationStates.filter(state => state.scenario === project.props.scenario)) assert.deepEqual(contextSummary(state.context), expected, '首次挂载也不能短暂使用旧输入');
  await view.click('返回报价单'); await view.click('打开报价'); await openEditorFields(view);
  if (view.button('放弃修改并打开')) await view.click('放弃修改并打开');
  assert.equal(root().props.scenario, previous.props.scenario);
  assert.deepEqual(contextSummary(root().props.context), { mode: 'equipment', currency: 'CNY', title: '旧设备 A', initialLineCount: 4 });
  assert.equal(platform.state.records.length, 1);
  assert.equal(view.faults.length, 0);
});

test('已有试算后使用场景模板，新Root首次背景与模板模式和实际选品同步', async t => {
  const { platform, view } = await workspaceView(t, true, false, {});
  await view.click('手动录入'); await view.click('开始设备产品报价'); await view.change('方案名称', '不应带入模板的旧标题');
  await view.click('返回报价单');
  const { sceneTemplates } = await loadDomain('src/domain/templates.ts');
  const template = sceneTemplates.find(item => item.mode === 'project');
  const catalog = sampleCatalog(), product = catalog.items.find(item => item.mode === 'project');
  await dispatch('saveCatalog', { catalog: { ...catalog, confirmed: true, templateBindings: [{ templateId: template.id, catalogIds: [product.line.id] }] }, expectedRevision: 1 });
  await view.click('刷新报价'); await view.click('模板库'); await view.click('查看项目服务模板'); await view.click(`使用模板 ${template.name}`); await openEditorFields(view);
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const expected = { mode: 'project', currency: 'CNY', title: template.name, initialLineCount: 1 };
  for (const state of view.conversationStates.filter(state => state.scenario === root.props.scenario)) assert.deepEqual(contextSummary(state.context), expected);
  assert.equal(view.field('方案名称').value, template.name); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('实际Tool规范多层换行后经callback确认进入Form和客户件，缺省条款保留用户原值', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project', false);
  await view.click('交付条款');
  await view.change('交付成果', '用户明确成果'); await view.change('验收与确认', '用户明确验收'); await view.change('不包含的服务与费用', '用户明确范围外');
  const agent = fixture.bundle.manifest.agents.find(item => item.key === 'quote-assistant');
  const patch = { note: String.raw`3次答疑已含\\n差旅本次未计入`, delivery: String.raw`11月6日前完成实施\r\n之后培训`, lines: [{ name: '用户培训', description: String.raw`预计8人参加\n按1场收费`, unit: '场', quantity: '1', price: '1500' }] };
  const result = await fixture.modules.server.dispatchServerInvocation({ kind: 'agent_tool', entryKey: agent.tools.find(tool => tool.key === 'suggest-quote').entry, input: { ...patch, basis: await readBasis(view) } });
  assert.equal(result.note, '3次答疑已含\n差旅本次未计入'); assert.equal(result.delivery, '11月6日前完成实施\n之后培训');
  for (const field of ['deliverables', 'acceptance', 'exclusions']) assert.equal(Object.hasOwn(result, field), false);
  const identity = { eventId: 'lf:1', conversationId: 'lf-conv', turnId: 'lf-turn', executionId: 'lf-run' };
  await view.conversationEvent('onTurnStarted', identity);
  await view.conversationEvent('onToolCall', { ...identity, eventId: 'lf:2', toolCallId: 'lf-tool', tool: { kind: 'app', key: 'suggest-quote', name: '报价建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...identity, eventId: 'lf:3', status: 'completed' });
  assert.equal(platform.state.records.length, 0); await view.click('接受全部修订'); await view.ready();
  assert.equal(view.field('对客条款').value, result.note); assert.equal(view.field('交付安排').value, result.delivery);
  assert.equal(view.field('交付成果').value, '用户明确成果'); assert.equal(view.field('验收与确认').value, '用户明确验收'); assert.equal(view.field('不包含的服务与费用').value, '用户明确范围外');
  await view.click('报价明细'); await view.click('编辑 用户培训'); assert.equal(view.field('用户培训说明').value, '预计8人参加\n按1场收费');
  assert.equal(view.button('接受所选修订'), undefined); await view.click('客户版预览');
  assert.ok(view.dialogText().includes(result.note)); assert.ok(view.dialogText().includes(result.delivery)); assert.ok(view.dialogText().includes('1,590.00'));
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});


for (const mode of ['equipment', 'distribution', 'project', 'recurring']) test(`${mode} App助手更新资料使用最新表单和元金额，保留当前方案且零正式写入`, async t => {
  const { platform, view } = await workspaceView(t); await start(view, mode);
  const owner = [...view.forms.values()].find(form => form.fields.lines), first = owner.values.lines[0];
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const scenario = root().props.scenario, original = root().props.context, rootId = root().id;
  const refresh = () => view.prepareTurn();
  await view.change(`${first.name}单价`, '1234.5678');
  assert.equal(root().props.context, original, '不能悄悄改写已有对话背景');
  let data = contextData((await refresh()).context.background);
  assert.equal(data.quote.mode, mode); assert.equal(data.quote.lines[0].price, '1234.5678');
  assert.equal(root().props.scenario, scenario); assert.equal(root().id, rootId); assert.ok(data.catalog.items.length);
  assert.equal(root().props.context.includes('内部底价'), false);
  assert.equal([...view.forms.values()].find(form => form.fields.lines), owner);
  await view.change(`${first.name}数量`, '3.');
  data = contextData((await view.prepareTurn()).context.background);
  assert.equal(data.quote.lines[0].quantity, '3.'); assert.equal(data.calculation.totals, null);
  assert.equal(view.field(`${first.name}数量`).value, '3.');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('App助手资料超限不替换已准备背景，保留原输入且可精简后重试', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project', false);
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const original = root().props.context, scenario = root().props.scenario;
  await view.click('交付条款'); await view.change('交付安排', '长'.repeat(10000));
  await assert.rejects(view.prepareTurn(), /32 KiB/);
  assert.equal(root().props.context, original);
  assert.equal(view.field('交付安排').value.length, 10000);
  await view.change('交付安排', '按确认范围交付');
  assert.equal(contextData((await view.prepareTurn()).context.background).quote.delivery, '按确认范围交付');
  assert.equal(root().props.scenario, scenario);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('左侧真实行引用经controller入Composer，发送时读取未保存修改，快捷问题不消费待发引用', async t => {
  const { platform, view } = await workspaceView(t); await start(view);
  const owner = [...view.forms.values()].find(form => form.fields.lines), first = owner.values.lines[0];
  await view.click(`引用 ${first.name}`);
  await view.change(`${first.name}数量`, '7');
  const prepared = await view.prepareTurn();
  assert.equal(prepared.references.length, 1);
  assert.equal(prepared.references[0].snapshot.quantity, '7');
  assert.equal(contextData(prepared.context.background).quote.lines[0].quantity, '7');
  assert.match(prepared.context.revision, /^[0-9a-f]{64}$/);
  await view.click('检查报价遗漏');
  assert.equal(view.conversationRequests.length, 1);
  assert.deepEqual(view.conversationRequests[0].references, []);
  assert.equal(contextData(view.conversationRequests[0].context.background).quote.lines[0].quantity, '7');
  assert.equal((await view.prepareTurn()).references.length, 1);
  await view.click(`删除 ${first.name}`);
  await assert.rejects(view.prepareTurn(), /已删除/);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('结果画布可引用重名的正确行，准备发送同步最新行而不自动发送', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const form = [...view.forms.values()].find(form => form.fields.lines), first = form.values.lines[0];
  await view.click(`复制 ${first.name}`);
  const latestForm = [...view.forms.values()].find(form => form.fields.lines);
  const duplicate = latestForm.values.lines.find(line => line.name === first.name && line.id !== first.id);
  assert.ok(duplicate);
  const index = latestForm.values.lines.findIndex(line => line.id === duplicate.id);
  await view.click('返回报价结果');
  const canvas = view.regionNodes('当前报价结果');
  const reference = canvas.find(node => node.props['aria-label'] === `讨论第${index + 1}项 ${duplicate.name}`);
  assert.ok(reference, '无需打开编辑器便可引用结果行');
  await view.dispatch(reference.props.onClick.callbackId);
  const prepared = await view.prepareTurn();
  assert.equal(prepared.references[0].value.lineId, duplicate.id);
  assert.equal(prepared.references[0].snapshot.id, duplicate.id);
  assert.equal(view.conversationRequests.length, 0);
  const source = await agentTool('read-quote', { scenario: prepared.context.scenario });
  assert.equal(contextData(source.context.join('')).quote.lines[index].id, duplicate.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('发送准备等待现有暂存，失败或等待期间编辑均拒绝发送并保留输入', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const first = [...view.forms.values()].find(form => form.fields.lines).values.lines[0];
  const originalSet = globalThis.ZHIKE_APP_KV.set;
  try {
    globalThis.ZHIKE_APP_KV.set = async () => { throw new Error('fixture_draft_unavailable'); };
    await assert.rejects(view.prepareTurn(), /fixture_draft_unavailable/);
  } finally { globalThis.ZHIKE_APP_KV.set = originalSet; }
  await view.change(`${first.name}数量`, '7');
  const prepared = await view.prepareTurn();
  assert.equal(contextData(prepared.context.background).quote.lines[0].quantity, '7');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '7');
  let release, started;
  const blocked = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { started = resolve; });
  let firstWrite = true;
  globalThis.ZHIKE_APP_KV.set = async (...args) => { if (firstWrite) { firstWrite = false; started(); await blocked; } return originalSet(...args); };
  try {
    const rejection = assert.rejects(view.prepareTurn(), /变化|更新/);
    await entered; await view.change(`${first.name}数量`, '8'); release(); await rejection;
  } finally { release(); globalThis.ZHIKE_APP_KV.set = originalSet; }
  assert.equal(view.field(`${first.name}数量`).value, '8');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '8');
  assert.equal(view.conversationRequests.length, 0); assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('轻量消息只选明细复用原采用，未采用时画布稳定且条款不被顺带写入', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: 'inline:1', conversationId: 'inline', executionId: 'inline', turnId: 'inline' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), note: '未选不得写入', changes: [{ action: 'update', lineId: line.id, quantity: '1.75' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'inline-result', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  const originalTotal = domain.formatMoney(domain.calculateDraftPricing(before.input).total, before.input.currency);
  assert.ok(view.regionText('当前报价结果').includes(originalTotal));
  assert.equal(view.regionText('当前报价结果').includes('本轮候选 · 尚未采用'), false);
  assert.ok(view.regionNodes('消息内报价调整').length, '轻量变化在真实消息位置审阅');
  const candidateTotal = domain.formatMoney(domain.calculateDraftPricing({ ...before.input, lines: before.input.lines.map(item => item.id === line.id ? { ...item, quantity: '1.75' } : item) }).total, before.input.currency);
  assert.ok(view.regionText('消息内报价调整').includes(candidateTotal));
  await view.selectChange('接受报价说明', true, '消息内报价调整');
  assert.equal(view.regionText('消息内报价调整').includes(candidateTotal), false, '只选条款时不能把完整候选金额冒充已选金额');
  await view.selectChange('接受报价说明', false, '消息内报价调整');
  await view.selectChange(`接受${line.name}`, true, '消息内报价调整');
  assert.equal(view.checkbox('接受报价说明').props.checked, false);
  const adopt = view.regionNodes('消息内报价调整').find(node => node.type === 'button' && node.children.some(id => view.nodes().find(child => child.id === id)?.props.text === '接受所选修订'));
  assert.ok(adopt); await view.dispatch(adopt.props.onClick.callbackId);
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '1.75', '消息内采用应完成');
  assert.equal((await dispatch('draftGet')).input.note, before.input.note);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  await view.click('撤销明细操作'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

for (const adoption of ['部分', '全部']) test(`普通对话关联修改直接原位核对，${adoption}采用有明确操作且保留撤销`, async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: 'direct-review', conversationId: 'direct-review', executionId: 'direct-review', turnId: 'direct-review' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '5', description: '实施工作量5人天，包含已确认培训。' }], delivery: '排期后续确认', deliverables: '接口实施与培训', exclusions: '不含跨城差旅' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'direct-review-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.ok(view.regionText(`报价第1项 ${line.name}`).includes('5'), '未经查看操作也直接显示拟改数量');
  assert.ok(view.regionText('本轮变化：交付安排').includes('排期后续确认'));
  assert.equal(view.visibleButton('接受全部修订'), true);
  assert.equal(view.visibleButton('接受所选修订'), false);
  await view.click('选择修订');
  await expectEventually(view, () => view.button('接受所选修订') !== undefined, '选择模式应完成异步重绘');
  assert.equal(view.button('接受所选修订').props.disabled, true);
  assert.equal(view.visibleButton('核对并保存'), false, '待核对期间不提供保存旧结果的入口');
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  if (adoption === '部分') { await view.selectChange('接受报价明细与周期', true); await view.click('接受所选修订'); }
  else { await view.click('收起选择'); await view.click('接受全部修订'); }
  await expectEventually(view, async () => { const draft = await dispatch('draftGet'); return draft.input.lines[0].quantity === '5' && (draft.input.exclusions ?? '') === (adoption === '部分' ? before.input.exclusions ?? '' : '不含跨城差旅') && view.visibleButton('撤销修改') && view.regionNodes('本轮变化：交付安排').length === 0; }, '显式采用完成后更新草稿和原位结果');
  const after = await dispatch('draftGet'); assert.equal(after.input.delivery, adoption === '部分' ? before.input.delivery : '排期后续确认'); assert.equal(after.input.exclusions ?? '', adoption === '部分' ? before.input.exclusions ?? '' : '不含跨城差旅');
  assert.equal(view.regionNodes('本轮变化：交付安排').length, 0);
  await view.click('撤销修改'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('只读检查卡从详情查看问题，不出现采用动作且报价保持原值', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), root = view.nodes().find(node => node.type === 'ConversationRoot');
  const event = { eventId: 'check-card', conversationId: 'check-card', executionId: 'check-card', turnId: 'check-card' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), questions: ['接口清单是否已经确认？'], checks: [{ label: '接口范围', status: 'pending', detail: '清单尚待双方确认。', source: '客户需求' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'check-card-tool', tool: { kind: 'app', key: 'suggest-quote', name: '检查' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.ok(view.regionNodes('报价检查摘要').length);
  await view.click('查看检查结果'); assert.equal(view.dialogCount(), 1);
  assert.ok(view.dialogText().includes('接口清单是否已经确认？')); assert.ok(view.dialogText().includes('清单尚待双方确认。'));
  assert.equal(view.button('接受所选修订'), undefined);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('返回对话'); assert.equal(view.dialogCount(), 0);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('本轮真实消息投影独立接收候选，历史同版本结果不自动重新激活', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), line = before.input.lines[0], prepared = await view.prepareTurn([]);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '4' }] });
  const publish = async (toolCallId, turnContext) => {
    const messages = view.nodes().find(node => node.type === 'ConversationMessages');
    await view.dispatch(messages.props.onToolViews.callbackId, [[{ messageId: 'projection', toolCallId, tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, result, turnContext, references: [], readOnly: false }]]);
  };
  await publish('old-projection', { ...prepared.context, turnToken: 'old-turn' });
  assert.equal(view.regionNodes('消息内报价调整').length, 0);
  await publish('live-projection', prepared.context);
  await expectEventually(view, () => view.regionNodes('消息内报价调整').length > 0, '本轮工具消息无需Root工具观察回调即可审阅');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange(`接受${line.name}`, true, '消息内报价调整');
  await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '4', '本轮投影采用应完成');
  await publish('live-projection', prepared.context);
  assert.equal(view.regionNodes('消息内报价调整').length, 0);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('消息内采用拒绝编辑后旧按钮，历史只读结果不能恢复采用入口', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: 'inline-stale', conversationId: 'inline-stale', executionId: 'inline-stale', turnId: 'inline-stale' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '4' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'inline-stale-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.selectChange(`接受${line.name}`, true, '消息内报价调整');
  const oldAdopt = view.captureClick('接受所选修订');
  await view.change(`${line.name}数量`, '7'); await oldAdopt();
  assert.equal(view.field(`${line.name}数量`).value, '7');
  assert.equal(view.regionNodes('消息内报价调整').length, 0);
  assert.equal(view.button('核对本次修改').props.disabled, true);
  const messages = view.nodes().find(node => node.type === 'ConversationMessages');
  await view.dispatch(messages.props.onToolViews.callbackId, [[{ messageId: event.conversationId, toolCallId: 'inline-stale-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, result, turnContext: (await view.prepareTurn()).context, references: [], readOnly: true }]]);
  assert.equal(view.regionNodes('消息内报价调整').length, 0);
  assert.equal(view.button('核对本次修改').props.disabled, true);
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '7');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('工具renderer卡进入原选择采用流程，重绘回调有效且不绕过目录与正式保存', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const event = { eventId: 'renderer:1', conversationId: 'renderer', executionId: 'renderer', turnId: 'renderer' };
  await view.conversationEvent('onTurnStarted', event);
  const source = await agentTool('read-quote', { scenario: root.props.scenario });
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const result = await agentTool('suggest-quote', { basis: source.basis, note: '额外建议，未选择不得采用', changes: [{ action: 'update', lineId: line.id, quantity: '1.75' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'renderer-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整建议' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  const review = view.captureClick('查看详情');
  await view.click('收起助手'); await review();
  assert.equal(view.field(`${line.name}数量`).value, line.quantity);
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  assert.equal(view.checkbox('接受报价说明').props.checked, false);
  assert.equal(view.button('接受所选修订').props.disabled, true);
  await view.selectChange('接受报价明细与周期', true); await view.click('接受所选修订');
  await expectEventually(view, () => view.field(`${line.name}数量`)?.value === '1.75', '已选明细进入Form');
  const after = await dispatch('draftGet');
  assert.equal(after.input.note, before.input.note);
  assert.equal(after.input.lines[0].quantity, '1.75');
  assert.equal(view.button('查看详情'), undefined, '已采用工具卡立即收起');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('结果上修改与删增撤销回读草稿，局部按键保持节点且不正式写入', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0], root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  const canvas = view.regionNodes('当前报价结果')[0].id;
  await view.click('修改第1项数量');
  const field = () => view.field('编辑第1项数量').node;
  const inputNode = field().id, formId = field().props.formId;
  await view.change('编辑第1项数量', '3');
  await view.change('编辑第1项数量', '3.5');
  assert.equal(field().props.formId, formId);
  assert.equal(field().id, inputNode); assert.equal((await dispatch('draftGet')).input.lines[0].quantity, line.quantity);
  await assert.rejects(view.prepareTurn(), /完成或取消/);
  await view.click('保存');
  await expectEventually(view, () => view.regionText('当前报价结果').includes('3.5'), '原处更新数量');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '3.5');
  assert.equal(view.regionNodes('当前报价结果')[0].id, canvas); assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root);
  await view.click('从结果移除第1项');
  assert.equal((await dispatch('draftGet')).input.lines.some(item => item.id === line.id), false);
  assert.equal((await dispatch('draftGet')).input.projectItems.some(item => item.lineId === line.id), false);
  await view.click('撤销修改'); await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '3.5', '撤销后草稿应恢复到最近修改');
  await view.click('添加报价项');
  const catalog = await dispatch('catalog'), item = catalog.catalog.items.find(item => item.mode === 'equipment');
  await view.click(`加入目录项目 ${item.line.name}`);
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines.at(-1)?.catalogItemId === item.line.id, '目录追加完成后再读取持久草稿');
  const added = (await dispatch('draftGet')).input.lines.at(-1);
  assert.equal(added.catalogItemId, item.line.id); assert.notEqual(added.id, line.id);
  await view.click('撤销修改'); assert.equal((await dispatch('draftGet')).input.lines.length, before.input.lines.length);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('原处条款修改合并当前值，非法输入保留并且不覆盖草稿', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet');
  await view.click('修改对客说明'); await view.change('编辑对客说明', '按已确认范围交付。'); await view.click('保存');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.note === '按已确认范围交付。', '条款显式提交完成后再回读草稿');
  assert.equal((await dispatch('draftGet')).input.note, '按已确认范围交付。');
  await view.click('修改第1项数量'); await view.change('编辑第1项数量', '0'); await view.click('保存');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, before.input.lines[0].quantity);
  assert.ok(view.field('编辑第1项数量')?.node.type === 'TextInput');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('原处输入与候选选择使用SDK表单合同，半输入不写草稿', async t => {
  const { view, before } = await feedbackWorkspace(t);
  await view.click('修改第1项数量');
  assert.equal(view.field('编辑第1项数量')?.node.type, 'TextInput');
  await view.change('编辑第1项数量', '5.5');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('取消');
  await view.click('添加报价项'); assert.equal(view.field('搜索可加入的目录项目')?.node.type, 'SearchInput');
  await view.click('用AI处理客户反馈'); assert.equal(view.field('对客户反馈的要求')?.node.type, 'TextArea');
  await view.change('对客户反馈的要求', '取消分公司与差旅，改线上培训。'); await view.click('生成建议');
  await feedbackResult(view, feedbackPatch(before.input), 'sdk-forms');
  assert.equal(view.field('接受关联修订')?.node.type, 'Checkbox');
  assert.equal(view.nodes().filter(node => ['input', 'textarea', 'select', 'form'].includes(node.type)).length, 0);
  assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(view.faults.length, 0);
});

test('局部AI在原处采用且拒绝越界候选，版本重验与零正式写入保持', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0], label = `第1项 ${line.name}`;
  await view.click(`用AI处理${label}`); await view.change(`对${label}的要求`, '工作量改成3人天'); await view.submitField(`对${label}的要求`);
  const request = view.conversationRequests.at(-1); assert.equal(request.references[0].snapshot.target.anchor.lineId, line.id);
  const event = { eventId: 'local-1', conversationId: view.nodes().find(node => node.type === 'ConversationRoot').props.scenario, executionId: 'local', turnId: 'local', references: request.references };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '3' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'local-result', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, before.input.lines[0].quantity);
  await view.selectChange(`接受关联修订`, true);
  const adopt = view.button('接受所选修订');
  assert.ok(!view.regionNodes('当前报价结果').some(node => node.id === adopt?.id), '核对决策位于顶部工作区');
  assert.ok(adopt);
  platform.state.catalogSetting.revision++;
  await view.dispatch(adopt.props.onClick.callbackId);
  await expectEventually(view, () => view.conversationRequests.length === 2, '目录变化应自动重新核对而不采用旧候选');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, before.input.lines[0].quantity);
  await recoveryTurn(view, { changes: [{ action: 'update', lineId: line.id, quantity: '3' }] }, 'local-repair');
  assert.equal(view.checkbox('接受关联修订').props.checked, false);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '3', '重新核对后仍由用户显式采用');
  await view.click('撤销修改');
  assert.equal(view.button(`用AI处理${label}`).props.open, false);
  await view.click(`用AI处理${label}`); await view.change(`对${label}的要求`, '润色说明'); await view.submitField(`对${label}的要求`);
  const second = { ...event, turnId: 'local-2', references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', second);
  const invalid = await agentTool('suggest-quote', { basis: await readBasis(view), alternatives: [{ name: '另一套A', reason: '不属于当前任务', patch: { note: '越界改动A' } }, { name: '另一套B', reason: '不属于当前任务', patch: { note: '越界改动B' } }] });
  await view.conversationEvent('onToolCall', { ...second, toolCallId: 'local-outside', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result: invalid });
  await view.conversationEvent('onTurnFinished', { ...second, status: 'completed' });
  await expectEventually(view, () => view.conversationRequests.length === 4, '越界建议应自动修正一次');
  assert.match(view.conversationRequests.at(-1).context.repair.reason, /只处理当前报价/);
  assert.equal(view.regionNodes('当前报价结果').some(node => node.props.onClick && node.children.some(id => view.nodes().find(child => child.id === id)?.props.text === '接受所选修订')), false);
  assert.equal((await dispatch('draftGet')).input.note, before.input.note);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

async function feedbackWorkspace(t) {
  const context = await workspaceView(t), { view } = context, base = presetQuote('project').lines[2];
  const product = (id, name, quantity, price, unit, description) => ({ mode: 'project', currency: 'CNY', free: false, line: { ...base, id, name, quantity, price, unit, description, included: true, discount: '0' } });
  const items = [product('hq', '总部现场实施', '4', '1800', '人天', '本期总部实施4人天'), product('branch', '三家分公司实施', '6', '1600', '人天', '三家分公司合计6人天'), product('onsite', '现场培训', '2', '3000', '场', '每场2小时，现场培训'), product('travel', '实施差旅', '1', '2000', '项', '本次现场服务差旅'), product('license', '软件许可', '1', '30000', '项', '原许可范围不变'), product('online', '线上培训', '1', '1500', '场', '每场2小时，线上培训，与现场培训覆盖同一课程'), product('support', '用户验收与上线支持', '1', '2200', '人天', '每人天8小时；支持验收用例执行、用户培训和上线检查。不含新增需求开发。')];
  await dispatch('saveCatalog', { catalog: { schemaVersion: 1, confirmed: true, items }, expectedRevision: 1 });
  await view.click('刷新报价'); await start(view, 'project', false); await view.click('添加产品／服务');
  for (const item of items.filter(item => !['online', 'support'].includes(item.line.id))) await view.change(`选择 ${item.line.name}`, true);
  await view.click('加入报价（5）'); await view.linesReady(5); await view.click('交付条款');
  await view.change('交付安排', '本期总部与三家分公司实施，现场培训2场，差旅包含。');
  await view.change('不包含的服务与费用', '额外开发不包含。'); await view.click('返回报价结果');
  return { ...context, before: await dispatch('draftGet'), items };
}
async function feedbackResult(view, patch, turnId) {
  const event = { eventId: turnId, conversationId: view.nodes().find(node => node.type === 'ConversationRoot').props.scenario, executionId: turnId, turnId, references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), ...patch });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: `tool-${turnId}`, tool: { kind: 'app', key: 'suggest-quote', name: '反馈调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
}

test('更多操作不复制规格正文，显式编辑说明取消与保存保持原流程', async t => {
  const { view, before, platform } = await feedbackWorkspace(t);
  const label = '报价第2项 三家分公司实施', description = before.input.lines[1].description;
  assert.ok(description);
  const occurrences = () => view.regionNodes(label).filter(node => node.type === 'TextValue' && node.props.text === description).length;
  assert.equal(occurrences(), 1, '正文只展示一次，更多操作不能重新显示同一字段值');
  await view.click('修改第2项说明'); await view.change('编辑第2项说明', '取消的临时意见'); await view.click('取消');
  assert.equal((await dispatch('draftGet')).input.lines[1].description, description);
  await view.click('修改第2项说明'); await view.change('编辑第2项说明', '本期按确认清单远程实施。'); await view.click('保存');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[1].description === '本期按确认清单远程实施。', '显式保存说明应暂存');
  assert.equal(view.regionNodes(label).filter(node=>node.type==='TextValue' && node.props.text === '本期按确认清单远程实施。').length, 1);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('选文请求直接发送当前原文，取消零发送，显式采用才更新草稿', async t => {
  const { view, before, platform } = await feedbackWorkspace(t);
  await view.click('用AI处理第2项 三家分公司实施');
  assert.equal(view.pendingReferences.size, 0);
  await view.change('对第2项 三家分公司实施的要求', '暂时不发送');
  await view.dispatch(view.button('用AI处理第2项 三家分公司实施').props.onOpenChange.callbackId,[false]);
  assert.equal(view.conversationRequests.length, 0);
  assert.equal(view.pendingReferences.size, 0, '打开或取消不建立空引用');
  await view.click('用AI处理交付安排');
  await view.dispatch(view.button('用AI处理第2项 三家分公司实施').props.onOpenChange.callbackId,[false]);
  assert.equal(view.button('用AI处理交付安排').props.open, true, '其他段落迟到关闭不影响当前输入');
  await view.change('对交付安排的要求', '分公司留到二期，本期仅总部远程交付。');
  await view.submitField('对交付安排的要求');
  const request = view.conversationRequests.at(-1);
  assert.equal(request.references.length, 1);
  assert.equal(request.references[0].snapshot.comment, '分公司留到二期，本期仅总部远程交付。');
  assert.equal(request.context.quoteId, before.quoteId ?? '');
  assert.equal(view.pendingReferences.size, 0);
  assert.deepEqual(view.composerInputs, [], '局部请求不能覆盖主输入框');
  await feedbackResult(view, { delivery: '本期仅总部远程交付，分公司留到二期。' }, 'direct-comment');
  await expectEventually(view, async () => !!(await dispatch('draftGet')).revision, '候选须持久化');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.delivery === '本期仅总部远程交付，分公司留到二期。', '显式采用才写工作草稿');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});
const feedbackPatch = input => ({ changes: input.lines.filter(line => ['三家分公司实施', '现场培训', '实施差旅'].includes(line.name)).map(line => ({ action: 'remove', lineId: line.id })).concat({ action: 'add', catalogItemId: 'online', quantity: '2' }), delivery: '本期仅总部实施，线上培训2场；三家分公司留到二期。', exclusions: '额外开发不包含。分公司实施不在本期范围。' });

test('原位审阅保留拟删明细、展示拟增与关联条款，预览零写入，采用收起并可撤销', async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈');
  await expectEventually(view, () => !!view.field('对客户反馈的要求'), '反馈表单应完成SDK注册');
  await view.change('对客户反馈的要求', '分公司留到二期，改线上培训，不含差旅。'); await view.click('生成建议');
  const patch = feedbackPatch(before.input); await feedbackResult(view, patch, 'inplace-review');
  assert.ok(view.regionText('本轮变化：交付安排').includes('线上培训2场'), JSON.stringify({ text: view.regionText('当前报价结果'), faults: view.faults }));
  assert.ok(view.regionText('报价第2项 三家分公司实施').includes('删除'));
  assert.ok(view.regionText('报价第6项 线上培训').includes('新增'));
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('原报价预览'); assert.ok(view.dialogText().includes(before.input.delivery)); assert.equal(view.dialogText().includes(patch.delivery), false); await view.click('返回编辑报价');
  assert.equal(view.checkbox('接受关联修订').props.checked, false);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.delivery === patch.delivery && view.button('用AI处理客户反馈')?.props['aria-expanded'] === false && view.regionNodes('本轮变化：交付安排').length === 0, '采用更新草稿并关闭原处反馈与修订投影');
  assert.equal(view.button('用AI处理客户反馈').props['aria-expanded'], false, '采用后关闭原处反馈');
  assert.equal(view.regionNodes('本轮变化：交付安排').length, 0);
  await view.click('客户版预览'); assert.ok(view.dialogText().includes(patch.delivery)); await view.click('返回编辑报价');
  await view.click('撤销修改'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('原位候选不占用人工编辑，人工修改后撤去过期投影并拒绝采用', async t => {
  const { view, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '分公司留到二期，改线上培训。'); await view.click('生成建议');
  await feedbackResult(view, feedbackPatch(before.input), 'inplace-stale');
  assert.ok(view.regionNodes('本轮变化：交付安排').length);
  await view.click('修改第1项数量'); await view.change('编辑第1项数量', '5'); await view.click('保存');
  assert.equal(view.regionNodes('本轮变化：交付安排').length, 0);
  assert.equal(view.button('接受所选修订').props.disabled, true);
  const after = (await dispatch('draftGet')).input; assert.equal(after.lines[0].quantity, '5'); assert.equal(after.delivery, before.input.delivery); assert.equal(after.lines.length, before.input.lines.length); assert.equal(view.faults.length, 0);
});

test('条款锚点产生原位候选时保留同一输入与审阅，整组采用后关闭', async t => {
  const { view, before } = await feedbackWorkspace(t);
  await view.click('用AI处理交付安排'); await view.change('对交付安排的要求', '分两批远程交付，不含培训。'); await view.submitField('对交付安排的要求');
  await feedbackResult(view, { delivery: '按双方确认清单分两批远程交付。', exclusions: '不含培训。' }, 'inplace-term-anchor');
  assert.ok(view.checkbox('接受关联修订'), '被修改条款仍持有原处审阅入口');
  assert.equal(view.button('用AI处理交付安排').props.open, false);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.exclusions === '不含培训。', '条款入口可以完成关联采用');
  assert.equal(view.button('用AI处理交付安排').props.open, false);
  await view.click('撤销修改'); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(view.faults.length, 0);
});

test('客户反馈关联删增和交付排除一次核价采用，撤销与无关成交价保持', async t => {
  const { view, platform, before } = await feedbackWorkspace(t), root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  await view.click('用AI处理第2项 三家分公司实施'); await view.change('对第2项 三家分公司实施的要求', '本期只做总部，三家分公司留到二期。原来两场培训改线上，差旅去掉，其他价格和付款照旧。'); await view.submitField('对第2项 三家分公司实施的要求');
  assert.equal(view.conversationRequests.at(-1).references[0].snapshot.target.anchor.lineId, before.input.lines[1].id);
  const patch = feedbackPatch(before.input); await feedbackResult(view, patch, 'feedback-full');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.ok(view.regionText('当前报价结果').includes('线上培训')); assert.equal(view.checkbox('接受关联修订').props.checked, false); assert.equal(view.button('接受所选修订').props.disabled, true);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.delivery === patch.delivery, '关联采用应完成持久化');
  const after = await dispatch('draftGet');
  assert.deepEqual(after.input.lines.map(line => line.name), ['总部现场实施', '软件许可', '线上培训']);
  assert.equal(after.input.lines[0].price, before.input.lines[0].price); assert.equal(after.input.lines[1].price, before.input.lines[4].price); assert.equal(after.input.lines[2].quantity, '2'); assert.equal(after.input.lines[2].catalogItemId, 'online'); assert.equal(after.input.lines[2].price, '1500');
  assert.equal(after.input.delivery, patch.delivery); assert.equal(after.input.exclusions, patch.exclusions); assert.deepEqual(after.input.payments, before.input.payments); assert.equal(domain.calculateDraftPricing(after.input).total, '4261200');
  assert.deepEqual(after.input.projectItems.map(item => item.lineId).sort(), after.input.lines.map(line => line.id).sort());
  await view.click('撤销修改');
  await expectEventually(view, async () => JSON.stringify((await dispatch('draftGet')).input) === JSON.stringify(before.input), '撤销应完成持久化后再核对');
  assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(view.button('用AI处理第2项 三家分公司实施').props.open, false);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root); assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('客户反馈未决条件阻止整组采用，补充回答后仍包含前轮删项和条款', async t => {
  const { view, platform, before } = await feedbackWorkspace(t), root = view.nodes().find(node => node.type === 'ConversationRoot');
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只做总部，分公司第二期，培训改线上，差旅去掉。'); await view.click('生成建议');
  await feedbackResult(view, { changes: [{ action: 'remove', lineId: before.input.lines[1].id }], questions: ['线上培训仍为两场吗？'] }, 'feedback-ask');
  assert.equal(view.button('接受所选修订')?.props.disabled ?? true, true); assert.equal(view.checkbox('接受关联修订'), undefined); assert.ok(view.regionText('当前报价结果').includes('线上培训仍为两场吗')); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.change('对客户反馈的要求', '对，还是原来两场，其他按刚才说的。'); await view.click('生成建议');
  await feedbackResult(view, feedbackPatch(before.input), 'feedback-answer');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id); assert.equal(view.conversationRequests.length, 2);
  await view.selectChange('接受关联修订', true); const oldAdopt = await view.captureClick('接受所选修订');
  platform.state.catalogSetting.revision++; await oldAdopt();
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await expectEventually(view, () => view.conversationRequests.length === 3, '目录变化后自动重新核对，保留两轮澄清要求');
  await feedbackResult(view, feedbackPatch(before.input), 'feedback-refresh');
  assert.equal(view.checkbox('接受关联修订').props.checked, false); await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines.some(line => line.catalogItemId === 'online'), '补充回答的关联调整应完成暂存');
  const after = await dispatch('draftGet'); assert.equal(after.input.lines.some(line => line.name === '三家分公司实施' || line.name === '实施差旅'), false); assert.equal(after.input.lines.find(line => line.name === '线上培训').quantity, '2'); assert.equal(after.input.exclusions, feedbackPatch(before.input).exclusions);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});


test('目录新增本单服务范围从工具审阅到草稿和客户预览保持一致，目录不变且可撤销', async t => {
  const { view, platform, before } = await feedbackWorkspace(t), catalogBefore = structuredClone(platform.state.catalogSetting);
  const scope = '1名顾问远程半天，协助验收清单核对和上线切换答疑；不含用户培训、新功能开发，上线日期另行确认。';
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '新增半人天验收上线协助，不含培训和开发，原来项目价格和付款照旧。'); await view.click('生成建议');
  const patch = { changes: [{ action: 'add', catalogItemId: 'support', quantity: '0.5', description: scope }], exclusions: '额外开发不包含。新增验收上线协助不含用户培训、新功能开发，不承诺上线日期。' };
  await feedbackResult(view, patch, 'scoped-support');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.ok(view.regionText('当前报价结果').includes(scope), '采用前能够核对本次服务范围');
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines.some(line => line.catalogItemId === 'support'), '本单服务范围采用后应完成暂存');
  const after = await dispatch('draftGet'), added = after.input.lines.at(-1);
  assert.deepEqual(after.input.lines.slice(0, -1), before.input.lines); assert.deepEqual(after.input.payments, before.input.payments);
  assert.equal(added.name, '用户验收与上线支持'); assert.equal(added.description, scope); assert.equal(added.catalogItemId, 'support'); assert.equal(added.quantity, '0.5'); assert.equal(added.price, '2200'); assert.equal(added.unit, '人天');
  assert.equal(after.input.exclusions, patch.exclusions); assert.deepEqual(platform.state.catalogSetting, catalogBefore);
  await view.click('客户版预览'); assert.ok(view.dialogText().includes(scope)); assert.ok(view.dialogText().includes(patch.exclusions)); assert.equal(view.dialogText().includes('支持验收用例执行、用户培训和上线检查'), false);
  await view.click('返回编辑报价'); await view.click('撤销修改'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.deepEqual(platform.state.catalogSetting, catalogBefore); assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('整份助手目录新增也能先核对本单说明，再采用进入同一客户件', async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  const scope = '半人天远程协助验收清单核对与切换答疑；不含培训和新开发。';
  const event = { eventId: 'global-scope', conversationId: 'global-scope', executionId: 'global-scope', turnId: 'global-scope' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'add', catalogItemId: 'support', quantity: '0.5', description: scope }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'global-scope-tool', tool: { kind: 'app', key: 'suggest-quote', name: '新增服务' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.ok(view.text().includes(scope), '整份助手采用前也显示本单范围'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('接受全部修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines.at(-1)?.description === scope, '整份助手采用后应完成本单说明暂存');
  assert.equal((await dispatch('draftGet')).input.lines.at(-1).description, scope);
  await view.click('客户版预览'); assert.ok(view.dialogText().includes(scope)); assert.equal(view.dialogText().includes('支持验收用例执行、用户培训和上线检查'), false);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

async function recoveryTurn(view, patch, id, status = 'completed') {
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const event = { eventId: id, conversationId: root.props.scenario, executionId: id, turnId: id, references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), ...patch });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: `${id}-tool`, tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status });
  return event;
}
const outsideTask = () => ({ alternatives: [{ name: '甲', reason: '替代', patch: { note: '甲' } }, { name: '乙', reason: '替代', patch: { note: '乙' } }] });

test('客户反馈处理中只读预览可用，原处澄清后核对关联建议并采用撤销', async t => {
  const { view, platform } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  await view.click('用AI处理客户反馈');
  const request = '不含培训，远程交付、分两批上线，数量、单价和预算不变。';
  await view.change('对客户反馈的要求', request); await view.click('生成建议');
  assert.equal(view.conversationRequests.at(-1).text, request, '聊天保留用户原话，任务边界通过已有引用上下文提供');
  const event = { eventId: 'continuity-working', conversationId: root.props.scenario, executionId: 'continuity-working', turnId: 'continuity-working', references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  assert.equal(view.button('客户版预览').props.disabled, false, '生成建议只阻止写入，不阻止预览原报价');
  assert.equal(view.button('修改第1项数量').props.disabled, true);
  await view.click('客户版预览');
  assert.ok(view.dialogText().includes(before.input.title)); assert.ok(view.dialogText().includes(domain.formatMoney(domain.calculateDraftPricing(before.input).total, before.input.currency)));
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('返回编辑报价');
  const ask = await agentTool('suggest-quote', { basis: await readBasis(view), questions: ['两批的具体范围是否按双方另行确认的接口清单执行？'] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'continuity-question', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result: ask });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.equal(view.checkbox('接受关联修订'), undefined); assert.equal(view.button('接受所选修订'), undefined);
  await view.change('对客户反馈的要求', '对，两批范围按双方另行确认的接口清单，先不要承诺上线日期。'); await view.click('生成建议');
  const patch = { changes: [{ action: 'update', lineId: line.id, description: `${line.description}\n本单按远程方式交付；分两批执行，批次范围按双方另行确认的接口清单，不承诺上线日期。` }], delivery: '按双方另行确认的接口清单分两批远程交付，不承诺具体上线日期。', exclusions: `${before.input.exclusions || ''}\n本单不含用户培训。`, checks: [{ label: '保留后续确认约定', status: 'pass', detail: '本次不填具体批次清单和日期，保持原数量、单价和付款；不表示日期或清单已确认。', source: '两批范围按双方另行确认的接口清单，先不要承诺上线日期。' }] };
  await recoveryTurn(view, patch, 'continuity-ready');
  const region = view.regionNodes('当前报价结果'), nodes = new Map(view.nodes().map(node => [node.id, node]));
  const visibleText = node => node.props.hidden || node.props.style?.display === 'none' || node.props.role === 'deletion' ? '' : node.type === 'TextValue' ? node.props.text : (node.type === 'details' && !node.props.open ? node.children.slice(0, 1) : node.children).map(id => visibleText(nodes.get(id))).join('');
  assert.ok(visibleText(region[0]).includes(patch.delivery), '交付建议直接可核对，不必先打开隐藏详情');
  assert.ok(visibleText(region[0]).includes(patch.changes[0].description), '关联明细范围在采用前直接可核对');
  assert.equal(view.conversationRequests.length, 2); assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root.id);
  assert.equal(view.checkbox('接受关联修订').props.checked, false); assert.equal(view.button('接受所选修订').props.disabled, true);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.delivery === patch.delivery, '关联调整应一起暂存');
  const after = (await dispatch('draftGet')).input;
  assert.equal(after.lines[0].description, patch.changes[0].description); assert.equal(after.exclusions, patch.exclusions);
  assert.deepEqual(after.lines.map(({ quantity, price, discount }) => ({ quantity, price, discount })), before.input.lines.map(({ quantity, price, discount }) => ({ quantity, price, discount })));
  assert.equal(domain.calculateDraftPricing(after).total, domain.calculateDraftPricing(before.input).total); assert.equal(after.tax, before.input.tax); assert.deepEqual(after.payments, before.input.payments);
  await view.click('客户版预览'); assert.ok(view.dialogText().includes(patch.delivery)); assert.ok(view.dialogText().includes(patch.exclusions));
  await view.click('返回编辑报价'); await view.click('撤销修改'); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('局部候选校验失败自动续接一次，保留原要求且显式采用后可撤销', async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  const request = '客户只保留总部，分公司第二期，培训改线上两场，差旅去掉，其他价格付款照旧。';
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', request); await view.click('生成建议');
  const failed = await recoveryTurn(view, outsideTask(), 'repair-first');
  await expectEventually(view, () => view.conversationRequests.length === 2, '校验失败应在原轮结束后自动续接');
  const next = view.conversationRequests[1]; assert.equal(next.context.repair.request, request); assert.match(next.context.repair.reason, /当前报价/); assert.equal(next.references[0].snapshot.target.kind, 'task');
  assert.ok(next.text.length <= 30, '自动续接只显示简短进度指令'); assert.equal(next.text.includes(request), false, '原要求通过上下文保留，不重复写入对话');
  await view.conversationEvent('onTurnFinished', { ...failed, status: 'completed' }); assert.equal(view.conversationRequests.length, 2);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await recoveryTurn(view, feedbackPatch(before.input), 'repair-success');
  assert.equal(view.checkbox('接受关联修订').props.checked, false); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines.some(line => line.catalogItemId === 'online') && view.visibleButton('撤销修改'), '修复候选显式采用后暂存且原位更新完成');
  const after = await dispatch('draftGet'); assert.equal(after.input.lines.length, 3); assert.equal(after.input.exclusions, feedbackPatch(before.input).exclusions); assert.deepEqual(after.input.payments, before.input.payments);
  await view.click('撤销修改'); await expectEventually(view, async () => JSON.stringify((await dispatch('draftGet')).input) === JSON.stringify(before.input), '撤销恢复原报价');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('局部发送重绘后已排队的会话回调仍可完成当前轮', async t => {
  const { view, before } = await feedbackWorkspace(t);
  const root = view.nodes().find(node => node.type === 'ConversationRoot');
  const callbacks = Object.fromEntries(['onTurnStarted', 'onTurnFinished', 'onToolCall'].map(name => [name, root.props[name].callbackId]));
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只补充范围说明'); await view.click('生成建议');
  const event = { eventId: 'queued-callback', conversationId: root.props.scenario, executionId: 'queued-callback', turnId: 'queued-callback', references: view.conversationRequests.at(-1).references };
  await view.dispatch(callbacks.onTurnStarted, [event]);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), note: '按书面范围交付' });
  await view.dispatch(callbacks.onToolCall, [{ ...event, toolCallId: 'queued-result', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'succeeded', result }]);
  await view.dispatch(callbacks.onTurnFinished, [{ ...event, status: 'completed' }]);
  assert.equal(view.checkbox('接受关联修订').props.disabled, false);
  assert.equal(view.conversationRequests.length, 1); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(view.faults.length, 0);
});

test('自动纠错持续失败停止，保留输入并允许用户明确重试和保留原报价', async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只整理本份报价的范围'); await view.click('生成建议');
  await recoveryTurn(view, outsideTask(), 'repair-budget-a');
  await expectEventually(view, () => view.conversationRequests.length === 2, '应只自动续接一次');
  await recoveryTurn(view, outsideTask(), 'repair-budget-b'); await view.ready();
  assert.equal(view.conversationRequests.length, 2); assert.ok(view.button('重试这次调整')); assert.ok(view.button('补充要求')); assert.ok(view.button('保留原报价'));
  await view.click('重试这次调整'); await expectEventually(view, () => view.conversationRequests.length === 3, '用户明确重试开启新一轮');
  await recoveryTurn(view, { note: '仅整理本份范围' }, 'repair-manual-success');
  assert.deepEqual((await dispatch('draftGet')).input, before.input); await view.click('保留原报价');
  assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

for (const mutation of ['人工改动', '远端改动', '取消', '未知结果']) test(`纠错在${mutation}时停止，不重发或覆盖报价`, async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只调整这份报价的范围'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: `guard-${mutation}`, conversationId: root.props.scenario, executionId: `guard-${mutation}`, turnId: `guard-${mutation}`, references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  if (mutation === '未知结果') await view.conversationEvent('onError', { ...event, phase: 'transport', code: 'app_agent_tool_outcome_unknown', message: '未确认', retryable: true });
  else {
    const result = await agentTool('suggest-quote', { basis: await readBasis(view), ...outsideTask() });
    await view.conversationEvent('onToolCall', { ...event, toolCallId: 'guard-tool', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'succeeded', result });
  }
  if (mutation === '人工改动') await view.change('总部现场实施数量', '5');
  if (mutation === '远端改动') await dispatch('draftPut', { input: { ...before.input, note: '另一标签页已补充的条款' }, sourceId: before.sourceId ?? '', opportunityId: before.opportunityId ?? '', conversationScenario: before.conversationScenario, ...(before.quoteId ? { quoteId: before.quoteId } : {}) });
  await view.conversationEvent('onTurnFinished', { ...event, status: mutation === '取消' ? 'cancelled' : 'completed' });
  await view.ready(); await view.ready();
  if (mutation === '远端改动') await expectEventually(view, () => /任务.*变化/.test(view.text()), '远端校验完成后进入冲突状态');
  assert.equal(view.conversationRequests.length, 1);
  const after = await dispatch('draftGet');
  if (mutation === '人工改动') { await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '5', '人工改动应保留'); assert.equal(view.field('总部现场实施数量').value, '5'); }
  else if (mutation === '远端改动') {
    assert.equal(after.input.note, '另一标签页已补充的条款'); assert.match(view.text(), /任务.*变化/, '即使桥接隐藏异常，仍须进入版本冲突状态');
    await view.click('补充要求'); await view.change('对客户反馈的要求', '只整理交付安排，保留另一页补充的说明'); await view.click('生成建议');
    assert.deepEqual(await dispatch('draftGet'), after, '补充后再次发送也不能回写旧报价');
    assert.equal(view.visibleButton('读取最新报价并重试'), true, '补充要求被拒绝后，恢复动作不能藏在hidden祖先中');
    await view.click('读取最新报价并重试');
    assert.deepEqual(await dispatch('draftGet'), after, '显式读取最新快照不得触发暂存回写');
    assert.equal(view.field('对客条款').value, '另一标签页已补充的条款');
    assert.equal(view.conversationRequests.at(-1).context.repair.request, '只整理交付安排，保留另一页补充的说明');
    await recoveryTurn(view, { delivery: '交付安排按双方确认清单执行' }, 'remote-recovered');
    await view.selectChange('接受关联修订', true); await view.click('接受所选修订');
    await expectEventually(view, async () => (await dispatch('draftGet')).input.delivery === '交付安排按双方确认清单执行', '读取最新报价后可完成原处采用');
    assert.equal((await dispatch('draftGet')).input.note, after.input.note);
    await view.click('撤销修改'); await expectEventually(view, async () => JSON.stringify((await dispatch('draftGet')).input) === JSON.stringify(after.input), '撤销回到最新远端快照');
  }
  else assert.deepEqual(after.input, before.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

for (const terminal of ['取消', '未知结果', '权限失败']) test(`局部${terminal}后迟到合法候选不能重新开放采用`, async t => {
  const { view, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只更新范围说明'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: `late-${terminal}`, conversationId: root.props.scenario, executionId: `late-${terminal}`, turnId: `late-${terminal}`, references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  if (terminal === '未知结果') await view.conversationEvent('onError', { ...event, phase: 'transport', code: 'app_agent_tool_outcome_unknown', message: '未知', retryable: true });
  if (terminal === '权限失败') await view.conversationEvent('onToolCall', { ...event, toolCallId: 'denied', tool: { kind: 'app', key: 'suggest-quote', name: '调整报价' }, phase: 'failed', error: { code: 'app_agent_tool_denied', message: '拒绝' } });
  await view.conversationEvent('onTurnFinished', { ...event, status: terminal === '取消' ? 'cancelled' : 'failed' });
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), note: '迟到候选不得激活' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'late-valid', tool: { kind: 'app', key: 'suggest-quote', name: '调整报价' }, phase: 'succeeded', result });
  assert.ok(!view.checkbox('接受关联修订') || view.checkbox('接受关联修订').props.disabled, '终止后不得恢复采用资格');
  assert.equal(view.conversationRequests.length, 1); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(view.faults.length, 0);
});

test('读取最新报价期间开始本地半输入，停止恢复且保留输入节点', async t => {
  const { view, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只整理当前报价'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: 'refresh-edit', conversationId: root.props.scenario, executionId: 'refresh-edit', turnId: 'refresh-edit', references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), ...outsideTask() });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'refresh-edit-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整报价' }, phase: 'succeeded', result });
  await dispatch('draftPut', { input: { ...before.input, note: '远端更新' }, sourceId: before.sourceId ?? '', opportunityId: before.opportunityId ?? '', conversationScenario: before.conversationScenario, ...(before.quoteId ? { quoteId: before.quoteId } : {}) });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' }); await view.ready();
  const remote = await dispatch('draftGet'), originalGet = globalThis.ZHIKE_APP_KV.get;
  let entered, release, once = true;
  const started = new Promise(resolve => { entered = resolve; }), blocked = new Promise(resolve => { release = resolve; });
  globalThis.ZHIKE_APP_KV.get = async key => { if (once && key.startsWith('quote_draft_v1:')) { once = false; entered(); await blocked; } return originalGet(key); };
  try {
    const reading = view.click('读取最新报价并重试'); await started;
    await view.click('修改第1项数量'); const field = view.field('编辑第1项数量').node;
    await view.change('编辑第1项数量', '5.5'); release(); await reading;
    assert.equal(view.field('编辑第1项数量').node.id, field.id);
    assert.ok(view.button('保存')); assert.equal(view.conversationRequests.length, 1); assert.deepEqual(await dispatch('draftGet'), remote); assert.equal(view.faults.length, 0);
  } finally { release(); globalThis.ZHIKE_APP_KV.get = originalGet; }
});

test('同轮工具失败后已有有效建议，不再另发纠错请求', async t => {
  const { view, platform, before } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '只更新对客说明'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: 'same-turn', conversationId: root.props.scenario, executionId: 'same-turn', turnId: 'same-turn', references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'bad-args', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'failed', error: { code: 'app_agent_tool_arguments_invalid', message: '参数错误' } });
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), note: '本次范围另行确认' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'same-good', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' }); await view.ready();
  assert.equal(view.conversationRequests.length, 1); assert.equal(view.checkbox('接受关联修订').props.checked, false); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('纠错失败保留上次候选和新要求，补充后无需重新输入', async t => {
  const { view, before, platform } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '先补充范围说明'); await view.click('生成建议');
  await recoveryTurn(view, { note: '上次尚未采用的范围说明' }, 'previous-proposal');
  await view.selectChange('接受关联修订', true); const oldAdopt = await view.captureClick('接受所选修订');
  await view.click('继续调整'); const text = '这次只补充交付安排，原付款照旧'; await view.change('对客户反馈的要求', text);
  const inputId = view.field('对客户反馈的要求').node.id;
  await view.click('生成建议'); await recoveryTurn(view, outsideTask(), 'preserve-a');
  await expectEventually(view, () => view.conversationRequests.length === 3, '本次失败自动修正一次');
  await oldAdopt(); assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await recoveryTurn(view, outsideTask(), 'preserve-b');
  assert.ok(view.regionText('当前报价结果').includes('上次尚未采用的范围说明'));
  assert.equal(view.field('对客户反馈的要求').node.id, inputId);
  await view.click('补充要求'); await view.click('生成建议');
  assert.ok(view.conversationRequests.at(-1).text.includes(text)); assert.equal(view.conversationRequests.length, 4);
  assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

for (const mode of ['权限失败', '会话切换']) test(`纠错遇到${mode}保留报价且不自动继续`, async t => {
  const { view, before, platform } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '更新范围说明'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: mode, conversationId: root.props.scenario, executionId: mode, turnId: mode, references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'denied', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'failed', error: { code: mode === '权限失败' ? 'app_agent_tool_denied' : 'app_agent_tool_arguments_invalid', message: '失败' } });
  if (mode === '会话切换') {
    await view.conversationEvent('onState', { conversationId: 'a-new-conversation', status: 'idle', canSend: true, readOnly: false });
    const latestRoot = view.nodes().find(node => node.type === 'ConversationRoot'); await view.dispatch(latestRoot.props.onTurnFinished.callbackId, [{ ...event, status: 'completed' }]);
  } else await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.ready(); assert.equal(view.conversationRequests.length, 1); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('明确工具参数错误即使原轮失败也只自动修正一次', async t => {
  const { view, before, platform } = await feedbackWorkspace(t);
  await view.click('用AI处理客户反馈'); await view.change('对客户反馈的要求', '补充对客说明'); await view.click('生成建议');
  const root = view.nodes().find(node => node.type === 'ConversationRoot'), event = { eventId: 'schema-failed', conversationId: root.props.scenario, executionId: 'schema-failed', turnId: 'schema-failed', references: view.conversationRequests.at(-1).references };
  await view.conversationEvent('onTurnStarted', event);
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'bad-schema', tool: { kind: 'app', key: 'suggest-quote', name: '报价调整' }, phase: 'failed', error: { code: 'app_agent_tool_arguments_invalid', message: '格式不符' } });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'failed' });
  await expectEventually(view, () => view.conversationRequests.length === 2, '明确无副作用的参数错误可修正');
  await view.conversationEvent('onError', { ...event, phase: 'execution', code: 'old-error', message: '旧轮错误', retryable: false });
  await recoveryTurn(view, { note: '补充说明' }, 'after-schema');
  assert.equal(view.conversationRequests.length, 2); assert.equal(view.checkbox('接受关联修订').props.checked, false); assert.deepEqual((await dispatch('draftGet')).input, before.input); assert.equal(platform.state.records.length, 0); assert.equal(view.faults.length, 0);
});

test('待核对修订持久化：重进自动恢复diff和已选修改，只有显式采用才改工作报价', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: 'persistent-review', conversationId: 'persistent-review', executionId: 'persistent-review', turnId: 'persistent-review' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '5' }], delivery: '客户确认后排期', deliverables: '需求文档与实施', exclusions: '不含跨城差旅' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'persistent-review-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('选择修订'); await view.selectChange('接受报价明细与周期', true);
  await expectEventually(view, async () => (await dispatch('draftGet')).revision?.choices[0].selected.includes('pricing'), '勾选应保存到工作草稿');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  await view.click('产品与服务'); await view.click('当前报价');
  await expectEventually(view, () => view.visibleButton('接受所选修订'), '重进自动进入修订核对');
  assert.ok(view.regionText(`报价第1项 ${line.name}`).includes('5'));
  assert.equal(view.visibleButton('接受所选修订'), true); assert.equal(view.checkbox('接受报价明细与周期').props.checked, true);
  assert.equal(view.checkbox('接受交付安排').props.checked, false);
  await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '5', '显式采用应持久化');
  const adopted = await dispatch('draftGet'); assert.equal(adopted.input.delivery, before.input.delivery); assert.equal(adopted.revision, undefined);
  await view.click('产品与服务'); await view.click('当前报价'); await view.ready();
  assert.equal(view.visibleButton('接受全部修订'), false); assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '5');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});

test('切换到新对话清除旧执行错误，报价输入与同一会话容器保持', async t => {
  const { view } = await workspaceView(t); await start(view, 'project');
  const root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  const before = await dispatch('draftGet');
  await view.conversationEvent('onState', { conversationId: 'failed-chat', status: 'idle', canSend: true, readOnly: false });
  await view.conversationEvent('onError', { eventId: 'failed-chat-error', conversationId: 'failed-chat', phase: 'execution', code: 'fixture_error', message: 'fixture_old_conversation_error', retryable: false });
  assert.ok(view.text().includes('fixture_old_conversation_error'));
  await view.conversationEvent('onState', { conversationId: '', status: 'idle', canSend: true, readOnly: false });
  assert.equal(view.text().includes('fixture_old_conversation_error'), false);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
});

test('单项数量修改直接在报价正文核对且顶部可拒绝，不需先打开消息详情', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  const event = { eventId: 'simple-review:1', conversationId: 'simple-review', executionId: 'simple-review', turnId: 'simple-review' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '1.75' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'simple-review-result', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.ok(view.button('接受全部修订'));
  assert.ok(view.button('拒绝全部修订'));
  assert.ok(view.regionText('当前报价结果').includes('1.75'));
  assert.deepEqual((await dispatch('draftGet')).input, before.input, '呈现差异不采用或写入原报价');
  await view.click('拒绝全部修订');
  await expectEventually(view, () => !!view.button('核对并保存'), '拒绝后回到当前报价操作');
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('报价首层单价半输入、助手收起重开与核对往返保持同一工作，未复核不正式保存', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  await view.click('返回报价结果');
  const root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  const composer = view.nodes().find(node => node.type === 'ConversationComposer').id;
  const before = await dispatch('draftGet');
  const collapseBeforeEditing = view.captureClick('收起助手');
  await view.click('修改第1项单价'); await view.change('编辑第1项单价', '12.');
  assert.equal(view.button('核对并保存').props.disabled, true);
  await collapseBeforeEditing(); await view.click('打开助手');
  assert.equal(view.field('编辑第1项单价').value, '12.');
  await view.click('保存');
  assert.equal(view.field('编辑第1项单价').value, '12.', '非法单价保存失败保留半输入');
  assert.equal((await dispatch('draftGet')).input.lines[0].price, before.input.lines[0].price);
  await view.click('取消');
  await view.click('修改第1项单价'); await view.change('编辑第1项单价', '1234'); await view.click('保存');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].price === '1234', '原位单价沿用既有草稿保存');
  await view.click('核对并保存');
  await expectEventually(view, () => view.button('交付条款')?.props['aria-pressed'] === true, '核对进入既有条款与商务复核');
  await view.click('返回报价结果');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root);
  assert.equal(view.nodes().find(node => node.type === 'ConversationComposer').id, composer);
  assert.equal((await dispatch('draftGet')).input.lines[0].price, '1234');
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(view.faults.length, 0);
});

test('顶部核对与部分采用独立于报价正文，收起助手保持会话且采用后才能准备保存', async t => {
  const { platform, view } = await workspaceView(t); await start(view, 'project');
  await view.click('交付条款'); await view.change('不包含的服务与费用', '原有排除范围，未选时保持。');
  const before = await savedRevision(view, 'toolbar-review');
  const root = view.nodes().find(node => node.type === 'ConversationRoot').id;
  assert.ok(!view.regionText('当前报价结果').includes('接受全部修订'), '报价文书不承载修订决策');
  assert.ok(!view.regionText('当前报价结果').includes('编辑明细与条件'), '文书不承载编辑和保存导航');
  assert.equal(view.visibleButton('核对并保存'), false);
  await view.click('选择修订'); await view.selectChange('接受报价明细与周期', true);
  await view.click('收起助手');
  assert.equal(view.visibleButton('接受所选修订'), true);
  await view.click('接受所选修订');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '5' && view.visibleButton('核对并保存'), '收起助手仍可采用已选修改并恢复保存入口');
  const adopted = await dispatch('draftGet');
  assert.equal(adopted.input.note, before.input.note); assert.equal(adopted.input.exclusions, before.input.exclusions); assert.equal(adopted.revision, undefined);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
  assert.equal(view.visibleButton('核对并保存'), true);
  await view.click('打开助手'); assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, root);
  await view.click('核对并保存'); await expectEventually(view, () => view.button('交付条款')?.props['aria-pressed'] === true, '准备保存完成编辑器导航后进入交付条款');
  assert.equal(platform.state.records.length, 0);
  await acknowledge(view); await view.click(saveName(view));
  await expectEventually(view, () => platform.state.records.length === 1 && platform.state.files.length === 1, '顶部采用后通过既有确认流程保存记录与附件');
  const savedDocument = JSON.parse(platform.state.files[0].content).document;
  await view.click('报价预览'); assert.ok(view.dialogText().includes(savedDocument.number), '完整编辑器同样读取已保存编号'); await view.click('返回编辑报价');
  await view.click('返回报价结果'); await view.click('客户版预览');
  assert.ok(view.dialogText().includes(savedDocument.number), '已保存预览应读取正式编号');
  assert.ok(view.dialogText().includes(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(savedDocument.issuedAt))), '已保存预览应读取正式出具日期');
  await view.click('返回编辑报价'); await view.click('修改报价名称'); await view.change('编辑报价名称', '保存后继续修订'); await view.click('保存');
  await view.click('客户版预览'); assert.equal(view.dialogText().includes(savedDocument.number), false, '修改后的草稿不能冒用已保存编号');
  assert.equal(view.faults.length, 0);
});

async function savedRevision(view, toolCallId = 'saved-revision') {
  await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0];
  const event = { eventId: toolCallId, conversationId: toolCallId, executionId: toolCallId, turnId: toolCallId };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: line.id, quantity: '5' }], delivery: '客户确认后排期', deliverables: '需求文档与实施', exclusions: '不含差旅' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId, tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await expectEventually(view, async () => (await dispatch('draftGet')).revision?.toolCallId === toolCallId, '修订应保存');
  return before;
}

test('恢复AI原始草稿后仅打开完整编辑器不补写默认值，也不使修订过期或开放保存', async t => {
  const { view: original, platform } = await workspaceView(t); await start(original, 'project');
  const draft = await dispatch('draftGet'), input = { ...draft.input };
  delete input.commercialReview; delete input.deliverables; delete input.acceptance; delete input.exclusions;
  await dispatch('draftPut', { input, sourceId: draft.sourceId, opportunityId: draft.opportunityId, conversationScenario: draft.conversationScenario });
  original.dispose();
  const view = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'trial', { params: {} }); t.after(() => view.dispose()); await expectEventually(view, () => view.nodes().some(node => node.type === 'ConversationRoot'), '独立页面恢复原始草稿');
  const before = await dispatch('draftGet'), event = { eventId: 'untouched-editor', conversationId: 'untouched-editor', executionId: 'untouched-editor', turnId: 'untouched-editor' };
  await view.conversationEvent('onTurnStarted', event);
  assert.equal(before.input.commercialReview, undefined);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), changes: [{ action: 'update', lineId: input.lines[0].id, quantity: '5' }], delivery: '按确认清单远程交付', deliverables: '本次实施成果', exclusions: '不含培训' });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'untouched-editor-tool', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('编辑明细与条件'); await view.ready();
  assert.equal(view.button(saveName(view))?.props.disabled ?? true, true, '完整编辑器也不能保存未处理修订');
  await view.click('返回报价结果'); await view.prepareTurn();
  assert.deepEqual((await dispatch('draftGet')).input, before.input, '进入编辑器是只读操作，不能补写缺省字段');
  assert.equal(view.button('接受全部修订').props.disabled, false);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0); assert.equal(view.faults.length, 0);
});
for (const changed of ['input', 'catalog']) test(`持久修订在${changed}变化后保留且拒绝采用，放弃后重新进入不复活`, async t => {
  const { view: original, platform } = await workspaceView(t); await start(original, 'project');
  const before = await savedRevision(original), draft = await dispatch('draftGet'), target = { scenario: draft.conversationScenario, quoteId: '' };
  if (changed === 'input') await dispatch('draftPut', { input: { ...draft.input, title: '人工已改标题' }, sourceId: draft.sourceId, opportunityId: draft.opportunityId, conversationScenario: draft.conversationScenario });
  else platform.state.catalogSetting.revision++;
  await assert.rejects(() => dispatch('revisionAdopt', { ...target, operationKey: draft.revision.operationKey, all: true }), /变化/);
  assert.ok((await dispatch('draftGet')).revision);
  original.dispose();
  const view = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'trial', { params: {} }); t.after(view.dispose); await view.ready();
  await expectEventually(view, () => view.text().includes('本轮结果已过期'), '过期修订不能消失');
  await view.click('保留原方案');
  await expectEventually(view, async () => !(await dispatch('draftGet')).revision, '明确放弃应清除修订');
  await view.click('产品与服务'); await view.click('当前报价'); await view.ready();
  assert.equal(view.text().includes('本轮结果已过期'), false);
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, before.input.lines[0].quantity);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('修订写入失败保留diff并阻止离开，重试后最后勾选可恢复', async t => {
  let fail = false;
  const { view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'records' }, false, async request => { if (fail && request.action === 'revisionPut') throw new Error('fixture_revision_save_failed'); });
  await start(view, 'project'); await savedRevision(view); fail = true;
  await view.click('选择修订'); await view.selectChange('接受报价明细与周期', true);
  await expectEventually(view, () => view.text().includes('修订保存失败'), '保存失败不能显示成功');
  await view.click('产品与服务'); assert.equal(view.visibleButton('接受所选修订'), true, '保存失败留在报价页面');
  fail = false; await view.click('重试保存修订');
  await view.selectChange('接受交付安排', true); await view.selectChange('接受交付安排', false);
  await view.click('产品与服务'); await view.click('当前报价');
  await expectEventually(view, () => view.visibleButton('接受所选修订'), '重试后恢复已选修改');
  assert.deepEqual((await dispatch('draftGet')).revision.choices[0].selected, ['pricing']);
  assert.equal(view.checkbox('接受报价明细与周期').props.checked, true); assert.equal(view.checkbox('接受交付安排').props.checked, false);
});

test('修订仅属于当前成员与报价，拒绝伪造目标及已替换修订的采用', async t => {
  const { view } = await workspaceView(t); await start(view, 'project'); await savedRevision(view);
  const draft = await dispatch('draftGet'), payload = { scenario: draft.conversationScenario, quoteId: '', revision: draft.revision };
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_b';
  try { assert.equal(await dispatch('draftGet'), null); await assert.rejects(() => dispatch('revisionPut', payload), /当前成员/); } finally { globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_a'; }
  await assert.rejects(() => dispatch('revisionPut', { ...payload, memberId: 'member_b' }), /字段/);
  await assert.rejects(() => dispatch('revisionPut', { ...payload, scenario: 'quote:wrong' }), /当前成员/);
  await assert.rejects(() => dispatch('revisionPut', { ...payload, revision: { ...draft.revision, choices: [{ ...draft.revision.choices[0], selected: ['unknown'] }] } }), /修订格式/);
  await dispatch('revisionPut', { ...payload, revision: { ...draft.revision, operationKey: 'replacement' } });
  await assert.rejects(() => dispatch('revisionAdopt', { scenario: draft.conversationScenario, quoteId: '', operationKey: draft.revision.operationKey, all: true }), /已变化/);
  assert.deepEqual((await dispatch('draftGet')).input, draft.input);
});

test('配套每份独立恢复待核对修订，不能借另一报价身份采用', async t => {
  const { view: original, platform } = await workspaceView(t); await start(original, 'project');
  const monthly = sampleCatalog().items.find(item => item.line.kind === 'monthly');
  const proposal = await agentTool('suggest-quote', { basis: await readBasis(original), companion: { name: '运维隔离验收', mode: 'recurring', patch: { changes: [{ action: 'add', catalogItemId: monthly.line.id, quantity: '1' }] } } });
  const task = await dispatch('companionCreate', { proposal, operationKey: 'persistent-companion' }); original.dispose();
  const view = guestView({ invokeServerFunction: (entryKey, args) => fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args }) }, 'trial', { params: {} }); t.after(view.dispose); await view.ready();
  await view.click('编辑明细与条件');
  await savedRevision(view, 'task-persisted');
  const source = await dispatch('draftGet'), target = { scenario: task.scenario, quoteId: task.quotes[1].id };
  assert.equal(source.quoteId, task.activeId); assert.ok(source.revision);
  const other = await dispatch('draftGet', target); assert.equal(other.revision, undefined);
  await assert.rejects(() => dispatch('revisionPut', { ...target, revision: source.revision }), /来源/);
  await assert.rejects(() => dispatch('revisionAdopt', { ...target, operationKey: source.revision.operationKey, all: true }), /已变化/);
  await view.click('产品与服务'); await view.click('当前报价');
  await expectEventually(view, () => view.visibleButton('接受全部修订'), '任务内原报价恢复其修订');
  assert.deepEqual((await dispatch('draftGet', target)).input, other.input);
  assert.equal(platform.state.records.length, 0); assert.equal(platform.state.files.length, 0);
});

test('采用写入失败时正文与待核对修订均保留，成功重试后一起更新且撤销不复活修订', async t => {
  const { view } = await workspaceView(t); await start(view, 'project');
  const before = await savedRevision(view), kvSet = globalThis.ZHIKE_APP_KV.set;
  globalThis.ZHIKE_APP_KV.set = async () => { throw new Error('fixture_adopt_write_failed'); };
  try {
    await view.click('接受全部修订');
    await expectEventually(view, () => view.text().includes('fixture_adopt_write_failed'), '失败应明确显示');
    const failed = await dispatch('draftGet'); assert.deepEqual(failed.input, before.input); assert.ok(failed.revision);
  } finally { globalThis.ZHIKE_APP_KV.set = kvSet; }
  await view.click('接受全部修订'); await expectEventually(view, async () => !(await dispatch('draftGet')).revision, '成功采用清除修订');
  await view.click('撤销修改');
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === before.input.lines[0].quantity, '撤销恢复正文');
  assert.equal((await dispatch('draftGet')).revision, undefined);
});

test('采用已落盘但响应丢失时原请求可安全回读，不能重复增项或复活修订', async t => {
  const { view } = await workspaceView(t); await start(view, 'project'); await savedRevision(view);
  const before = await dispatch('draftGet'), payload = { scenario: before.conversationScenario, quoteId: '', operationKey: before.revision.operationKey, all: true };
  const kvSet = globalThis.ZHIKE_APP_KV.set;
  let written = false;
  globalThis.ZHIKE_APP_KV.set = async (...args) => { await kvSet(...args); written = true; throw new Error('fixture_response_lost'); };
  try { await assert.rejects(() => dispatch('revisionAdopt', payload), /fixture_response_lost/); } finally { globalThis.ZHIKE_APP_KV.set = kvSet; }
  assert.equal(written, true);
  const adopted = await dispatch('draftGet'), retried = await dispatch('revisionAdopt', payload);
  assert.equal(adopted.revision, undefined); assert.deepEqual(retried, adopted); assert.equal(adopted.input.lines[0].quantity, '5');
  await dispatch('draftPut', { input: { ...adopted.input, title: '后续人工调整' }, sourceId: adopted.sourceId, opportunityId: adopted.opportunityId, conversationScenario: adopted.conversationScenario });
  await assert.rejects(() => dispatch('revisionAdopt', payload), /已变化/);
});

test('替代修订恢复当前方案与各自勾选，不串选且不自动采用', async t => {
  const { view } = await workspaceView(t); await start(view, 'project'); await view.click('返回报价结果');
  const before = await dispatch('draftGet'), line = before.input.lines[0], event = { eventId: 'restore-options', conversationId: 'restore-options', executionId: 'restore-options', turnId: 'restore-options' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), alternatives: [
    { name: '精简范围', reason: '减少工作量', patch: { changes: [{ action: 'update', lineId: line.id, quantity: '4' }], note: '精简说明' } },
    { name: '完整范围', reason: '保留更多交付', patch: { changes: [{ action: 'update', lineId: line.id, quantity: '6' }], note: '完整说明' } },
  ] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'restore-options', tool: { kind: 'app', key: 'suggest-quote', name: '调整' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  await view.click('查看本轮调整'); await view.click('查看调整'); await view.selectChange('接受报价明细与周期', true);
  await view.click('审阅完整范围'); await view.click('查看调整'); await view.selectChange('接受报价说明', true);
  await view.click('产品与服务'); await view.click('当前报价');
  await expectEventually(view, () => view.button('审阅完整范围')?.props['aria-pressed'] === true, '自动恢复活动方案');
  await view.click('查看调整');
  assert.equal(view.checkbox('接受报价说明').props.checked, true); assert.equal(view.checkbox('接受报价明细与周期').props.checked, false);
  await view.click('审阅精简范围'); await view.click('查看调整');
  assert.equal(view.checkbox('接受报价说明').props.checked, false); assert.equal(view.checkbox('接受报价明细与周期').props.checked, true);
  assert.deepEqual((await dispatch('draftGet')).input, before.input);
});

test('显式采用进行中不能离开再用旧输入覆盖已采用报价', async t => {
  let block = false, enter, release;
  const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const { view } = await workspaceView(t, true, false, { opportunityId: 'opp_1', intent: 'records' }, false, async request => { if (block && request.action === 'revisionAdopt') { enter(); await gate; } });
  await start(view, 'project'); await savedRevision(view); block = true;
  await view.click('接受全部修订'); await entered;
  try {
    await view.click('产品与服务');
    assert.equal(view.visibleButton('接受全部修订'), true, '采用期间应留在报价，不能导航暂存旧输入');
  } finally { release(); }
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '5', '放行后采用结果持久化');
  await view.click('产品与服务'); await view.click('当前报价');
  assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '5'); assert.equal((await dispatch('draftGet')).revision, undefined);
});

test('恢复后立即采用会等待旧草稿暂存完成，迟到暂存不能覆盖修订采用', async t => {
  const { view: original } = await workspaceView(t); await start(original, 'project'); await savedRevision(original); original.dispose();
  let release, entered, adoptRequests = 0;
  const gate = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; });
  const view = guestView({ invokeServerFunction: async (entryKey, args) => {
    if (args[0].action === 'draftPut') { entered(); await gate; }
    if (args[0].action === 'revisionAdopt') adoptRequests++;
    return fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey, args });
  } }, 'trial', { params: {} }); t.after(view.dispose);
  await started; await expectEventually(view, () => view.visibleButton('接受全部修订'), '修订可恢复但暂存仍在途');
  try { await view.click('接受全部修订'); await delay(30); assert.equal(adoptRequests, 0, '采用先等待原草稿写入完成'); } finally { release(); }
  await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '5', '采用结果不得被迟到暂存覆盖');
  assert.equal((await dispatch('draftGet')).revision, undefined);
});

test('修订勾选保存与人工改量串行，迟到的修订保存不能覆盖人工输入', async t => {
  const { view } = await workspaceView(t); await start(view, 'project');
  const before = await savedRevision(view), kvSet = globalThis.ZHIKE_APP_KV.set;
  let blocked = false, enter, release;
  const started = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  globalThis.ZHIKE_APP_KV.set = async (key, raw, options) => {
    const value = JSON.parse(raw);
    if (!blocked && value.revision?.choices[0].selected.includes('pricing') && value.input.lines[0].quantity === before.input.lines[0].quantity) { blocked = true; enter(); await gate; }
    return kvSet(key, raw, options);
  };
  try {
    await view.click('选择修订'); await view.selectChange('接受报价明细与周期', true); await started;
    await view.click('编辑明细与条件'); await view.change(`${before.input.lines[0].name}数量`, '12'); await delay(40); release();
    await expectEventually(view, async () => (await dispatch('draftGet')).input.lines[0].quantity === '12', '修订写入不能覆盖后续人工改量');
    await view.click('产品与服务'); await view.click('当前报价');
    assert.equal((await dispatch('draftGet')).input.lines[0].quantity, '12'); assert.ok((await dispatch('draftGet')).revision);
  } finally { release(); globalThis.ZHIKE_APP_KV.set = kvSet; }
});

test('只读检查不会覆盖尚未处理的持久修订，关闭检查后重新进入仍恢复原diff', async t => {
  const { view } = await workspaceView(t); await start(view, 'project'); await savedRevision(view);
  const saved = await dispatch('draftGet'), event = { eventId: 'check-preserve', conversationId: 'check-preserve', executionId: 'check-preserve', turnId: 'check-preserve' };
  await view.conversationEvent('onTurnStarted', event);
  const result = await agentTool('suggest-quote', { basis: await readBasis(view), checks: [{ label: '范围待客户确认', status: 'pending', detail: '尚未确认', source: '用户未确认' }] });
  await view.conversationEvent('onToolCall', { ...event, toolCallId: 'check-preserve', tool: { kind: 'app', key: 'suggest-quote', name: '检查' }, phase: 'succeeded', result });
  await view.conversationEvent('onTurnFinished', { ...event, status: 'completed' });
  assert.deepEqual((await dispatch('draftGet')).revision, saved.revision);
  await view.click('查看检查结果'); assert.ok(view.dialogText().includes('尚未确认'));
  await view.click('返回对话'); assert.deepEqual((await dispatch('draftGet')).revision, saved.revision);
  await view.click('产品与服务'); await view.click('当前报价');
  await expectEventually(view, () => view.visibleButton('接受全部修订'), '原修订仍自动恢复');
  assert.deepEqual((await dispatch('draftGet')).input, saved.input);
});

test('已保存报价接受批注后从savedSource入口刷新，恢复工作草稿而不回写正式快照', async t => {
  const { view: original, platform } = await workspaceView(t);
  await start(original, 'project'); await acknowledge(original); await original.click(saveName(original));
  const sourceId = platform.state.records[0].recordId;
  await original.click('返回报价结果');
  await expectEventually(original, async () => (await dispatch('draftGet')).sourceId === sourceId, '来源身份应随已保存报价暂存');
  await original.click('用AI处理交付安排');
  await original.change('对交付安排的要求', '改为分两批远程交付，不改价格。'); await original.submitField('对交付安排的要求');
  await feedbackResult(original, { delivery:'分两批远程交付，不包含驻场。' }, 'saved-batch-refresh');
  await original.selectChange('接受关联修订', true); await original.click('接受所选修订');
  await expectEventually(original, async () => (await dispatch('draftGet')).input.delivery === '分两批远程交付，不包含驻场。', '采用已写工作草稿');
  const adopted = await dispatch('draftGet'), formal = await dispatch('load', sourceId);
  assert.notEqual(formal.snapshot.input.delivery, adopted.input.delivery);
  original.dispose();
  const view = guestView({ invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}) }, 'trial', {params:{savedSourceId:sourceId,opportunityId:'opp_1'}});
  t.after(()=>view.dispose());
  await expectEventually(view, () => view.regionText('当前报价结果').includes('分两批远程交付，不包含驻场。'), '刷新应恢复已采用草稿，不能从正式来源覆盖');
  assert.deepEqual((await dispatch('draftGet')).input, adopted.input);
  assert.deepEqual((await dispatch('load', sourceId)).snapshot, formal.snapshot);
  assert.equal(platform.state.records.length,1); assert.equal(platform.state.files.length,1); assert.equal(view.faults.length,0);
});

test('版本更多入口经真实Guest发出用户引用、渲染真实比较与登记确认，准备不写已发事实',async t=>{
 const {view,platform}=await workspaceView(t);
 const scenario='quote:version-menu';const input=defaultInput();
 const saved=await dispatch('save',{input:{...input,commercialReview:domain.reviewBasis(input)},sourceId:'',opportunityId:'opp_1',opportunityName:'智能产线采购',operationKey:crypto.randomUUID(),savedAt:'2026-10-11T08:00:00.000Z',conversationScenario:scenario});
 await view.click('刷新报价');await view.click('打开报价');await view.ready();
 await view.click('版本与已发');await view.click('比较版本');await expectEventually(view,()=>view.dialogCount()>0,'版本选择应打开：'+view.text());
 const left=view.nodes().find(n=>n.type==='select'&&n.props['aria-label']==='本次比较内容').props.onChange.callbackId;
 const right=view.nodes().find(n=>n.type==='select'&&n.props['aria-label']==='比较基准').props.onChange.callbackId;
 const compareBeforeChange=view.captureClick('在对话中比较');
 await view.dispatch(left,[{target:{value:saved.version.recordId}}]);
 await view.dispatch(right,[{target:{value:saved.version.recordId}}]);
 await view.dispatch(left,[{target:{value:'current'}}]);
 await compareBeforeChange();
 assert.equal(view.conversationRequests.at(-1).references.length,2);
 assert.deepEqual(view.conversationRequests.at(-1).references.map(ref=>ref.type),['quote-working','quote-version']);
 assert.equal(view.conversationRequests.at(-1).references[1].snapshot.input.title,input.title);
 const event=(key,result)=>({eventId:key,conversationId:'version-test',executionId:'e',turnId:'history-turn',toolCallId:key,tool:{kind:'app',key:'quote-history',name:'历史协作'},phase:'succeeded',result:{data:[JSON.stringify(result)]}});
 await view.conversationEvent('onTurnStarted',{eventId:'start',conversationId:'version-test',executionId:'e',turnId:'history-turn'});
 const scope={scenario,request:{operation:'compare',baselineId:saved.version.recordId}};
 const result=await dispatch('historyRead',scope);await view.conversationEvent('onToolCall',event('compare',result));
 await view.conversationEvent('onTurnFinished',{eventId:'finished',conversationId:'version-test',executionId:'e',turnId:'history-turn',status:'completed'});
 assert.equal(platform.state.historySettings.size,0);
 await view.conversationEvent('onTurnStarted',{eventId:'start2',conversationId:'version-test',executionId:'e',turnId:'history-turn'});
 const proposal=await dispatch('historyRead',{scenario,request:{operation:'prepareSent',details:{recordId:saved.version.recordId,recipient:'李经理',channel:'微信',occurredOn:'2026-10-19',period:'day'}}});
 await view.conversationEvent('onToolCall',event('register',proposal));
 await view.conversationEvent('onTurnFinished',{eventId:'finished2',conversationId:'version-test',executionId:'e',turnId:'history-turn',status:'completed'});
 assert.equal(platform.state.historySettings.size,0);await view.click('确认登记');
 assert.equal((await dispatch('historyRead',{scenario,request:{operation:'sent'}})).records.length,1);
 assert.equal(platform.state.records.length,1);assert.equal(platform.state.files.length,1);assert.equal(view.faults.length,0);
});

test('目录首次读取失败不会冒充零目录或权限不足，重试重新读取状态', async t => {
  let stateCalls = 0;
  const { view, platform } = await workspaceView(t, true, false, { intent: 'records' }, false, async request => {
    if (request.action === 'state' && ++stateCalls === 1) throw new Error('目录连接暂时中断');
  });
  await view.click('产品与服务'); await view.click('浏览目录');
  await expectEventually(view, () => view.text().includes('目录连接暂时中断'), '展示真实读取失败');
  assert.equal(view.text().includes('共 0 项'), false);
  assert.equal(view.text().includes('新版目录管理需要管理员配置当前用户授权'), false);
  await view.click('重新读取');
  await expectEventually(view, () => stateCalls === 2 && !view.text().includes('目录连接暂时中断'), '重试成功读取目录状态');
  assert.equal(view.text().includes('目录连接暂时中断'), false);
});

test('目录助手收起与展开保留同一个会话绑定和待发送引用', async t => {
  const { view } = await workspaceView(t);
  await view.click('产品与服务');
  const root = () => view.nodes().find(node => node.type === 'ConversationRoot');
  const binding = root().props.bindingId, rootId = root().id;
  await view.conversationEvent('onTurnFinished', { eventId: 'catalog-idle', conversationId: 'catalog-preserved', status: 'completed' });
  const viewport = view.nodes().find(node => node.type === 'ScrollViewport' && node.props.label === '目录工作区视窗');
  await view.dispatch(viewport.props.onViewportChange.callbackId, [{ scrollLeft: 0, scrollTop: 0, clientWidth: 900, clientHeight: 850, scrollWidth: 900, scrollHeight: 850, sequence: 1, reason: 'resize', appliedRequestId: null }]);
  const reference = { id: 'keep-reference', type: 'catalog-item', label: '未发送的目录项', value: { recordId: 'kept', revision: 1 } };
  view.pendingReferences.set(reference.id, reference);
  await view.click('收起目录助手');
  assert.equal(view.nodes().find(node => node.type === 'SplitLayout').props.asideHidden, true);
  assert.equal(root().id, rootId); assert.equal(root().props.bindingId, binding);
  await view.click('目录助手');
  assert.equal(view.nodes().find(node => node.type === 'SplitLayout').props.asideHidden, false);
  assert.equal(root().id, rootId); assert.equal(root().props.bindingId, binding);
  assert.deepEqual(view.pendingReferences.get(reference.id), reference);
  assert.equal(view.faults.length, 0);
});


for (const kind of ['change', 'bulk']) test(`目录${kind}核对由工具结果进入左侧，聊天不承载明细且切换保留会话`, async t => {
  const item = { ...sampleCatalog().items[0], specifications: [{ fieldSlug: 'spec_manual', label: '详细说明', type: 'text', value: '规格预览'.repeat(40) + '…' }], code: 'LAYOUT-01', line: { ...sampleCatalog().items[0].line, name: '分栏验收产品' } };
  const row = { rowKey: 'row_2', ordinal: 1, operation: 'create', values: { specifications_json: JSON.stringify({ version: 1, items: item.specifications }), catalog_key: item.line.id, code: item.code, enabled: true, name: item.line.name, description: item.line.description, unit_price: item.line.price, default_quantity: item.line.quantity, currency: 'CNY', category: item.mode, unit: item.line.unit, pricing_mode: item.line.kind, free: false }, sourceRef: {}, payloadDigest: 'row-digest' };
  const review = { importId: 'layout_import', state: 'preparing', total: 1, succeeded: 0, failed: 0, rows: [row], receipts: [], confirmationDigest: 'digest', nextAfter: null, sourceDescription: '核对分栏资料' };
  const change = { review, flowId: 'layout-flow', planned: [{ item }], before: {}, stage: 'prices', latest: true, approved: false, approvalDigest: 'approval' };
  const bulk = { id: 'layout_bulk', description: '整表分栏资料', total: 1, prepared: 1, phase: 'review', approved: false, stopped: false, products: review, prices: review, definitions: [] };
  const calls = []; let resolveLateSource;
  const lateSource = new Promise(resolve => { resolveLateSource = resolve; });
  const { view } = await workspaceView(t, true, false, { intent: 'records' }, false, async request => {
    calls.push(request);
    if (request.action === 'state') return { binding: { state: 'active' }, userAuthorizationReady: true };
    if (request.action === 'page') return { items: [], nextCursor: null };
    if (request.action === 'review') return change;
    if (request.action === 'bulkView') return bulk;
    if (request.action === 'fieldText') return { value: '规格完整原文'.repeat(3000) + '完整尾标' };
    if (['source', 'bulkSource'].includes(request.action) && request.payload.fieldSlug === 'spec_manual') return lateSource;
    if (request.action === 'source' || request.action === 'bulkSource') return { status: 'available', evidence: { kind: 'message', quote: '原始价格依据' } };
  });
  await view.click('产品与服务');
  const binding = view.nodes().find(node => node.type === 'ConversationRoot').props.bindingId;
  await view.conversationEvent('onToolCall', { conversationId: 'layout-chat', toolCallId: 'layout-tool', tool: { kind: 'app', key: kind === 'change' ? 'catalog-prepare' : 'catalog-excel' }, phase: 'succeeded', result: { data: [JSON.stringify(kind === 'change' ? change : bulk)] } });
  await expectEventually(view, () => view.regionText('企业目录与变更核对').includes('分栏验收产品'), '明细自动进入左侧工作区');
  assert.equal(view.regionText(kind === 'change' ? '目录核对入口' : '目录导入入口').includes('分栏验收产品'), false, '聊天只留摘要入口');
  assert.equal(view.regionText('企业目录与变更核对').includes('确认'), true);
  const bulkRoot = kind === 'bulk' ? view.nodes().find(node => node.props['aria-label'] === '整表目录核对').id : null;
  if (kind === 'bulk') {
    const snapshot = { scrollLeft: 0, scrollTop: 0, clientWidth: 720, clientHeight: 1000, scrollWidth: 720, scrollHeight: 1000, sequence: 1, reason: 'mount', appliedRequestId: null };
    const listHeight = () => view.nodes().find(node => node.type === 'DataTable' && node.props.label === 'Excel目录核对清单').props.height;
    await view.viewport('目录工作区视窗', snapshot); const originalHeight = listHeight();
    await view.viewport('目录工作区视窗', { ...snapshot, sequence: 2, reason: 'resize', scrollHeight: 1005 });
    assert.equal(listHeight(), originalHeight - 5, '实际溢出只回收相应清单空间');
    await view.viewport('目录工作区视窗', { ...snapshot, sequence: 3, reason: 'resize', clientWidth: 739, scrollWidth: 739 });
    assert.equal(listHeight(), originalHeight - 5, '外层滚动条消失后的宽度变化不能重新放大清单');
    await view.viewport('目录工作区视窗', { ...snapshot, sequence: 4, reason: 'resize', clientWidth: 739, scrollWidth: 739 });
    assert.equal(listHeight(), originalHeight - 5, '连续视窗通知保持稳定');
  }
  const rootBeforeEvidence = view.nodes().find(node => node.type === 'ConversationRoot');
  await view.click(kind === 'change' ? '查看差异与依据' : '查看依据');
  await expectEventually(view, () => view.regionText('目录资料与来源').includes('原始价格依据'), '右侧资料面板按原任务读取价格依据');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, rootBeforeEvidence.id, '查看依据不卸载原会话');
  assert.equal(calls.some(call => call.action === 'fieldText'), false, '尚未点击全文时不请求全文');
  await view.click('查看全文');
  await expectEventually(view, () => view.regionText('目录资料与来源').includes('完整尾标'), '点击后独立请求并显示完整尾标');
  const fullReads = calls.filter(call => call.action === 'fieldText');
  assert.equal(fullReads.length, 1); assert.equal(fullReads[0].payload.fieldSlug, 'spec_manual');
  await view.click('查看详细说明依据');
  await view.click('← 返回讨论');
  resolveLateSource({ status: 'available', evidence: { kind: 'message', quote: '迟到的原文' } });
  await view.ready();
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').id, rootBeforeEvidence.id, '返回讨论仍是同一会话');

  await view.click('浏览目录');
  await view.click(kind === 'change' ? '查看本次核对' : '查看导入核对');
  await expectEventually(view, () => view.regionText('企业目录与变更核对').includes('分栏验收产品'), '聊天入口恢复同一核对');
  assert.equal(view.nodes().find(node => node.type === 'ConversationRoot').props.bindingId, binding);
  if (bulkRoot) assert.equal(view.nodes().find(node => node.props['aria-label'] === '整表目录核对').id, bulkRoot, '切换不卸载Excel准备观察');
  await view.conversationEvent('onToolCall', { conversationId: 'layout-chat', toolCallId: 'layout-tool', tool: { kind: 'app', key: kind === 'change' ? 'catalog-prepare' : 'catalog-excel' }, phase: 'succeeded', readOnly: true, result: { data: [JSON.stringify(kind === 'change' ? change : bulk)] } });
  await view.click(kind === 'change' ? '查看本次核对' : '查看导入核对');
  assert.equal(view.visibleButton(kind === 'change' ? '确认全部 1 项' : '确认新增 1 项产品及标准价'), false, '历史只读结果不能因移到左侧恢复写权限');
  assert.equal(calls.some(call => ['confirm', 'bulkConfirm', 'resume', 'bulkResume'].includes(call.action)), false, '打开核对与来源不自动确认');
  assert.equal(view.faults.length, 0);
});

test('首份候选后的无工具回合保留过期保护，可在原会话显式重新生成且不消费未发送引用', async t => {
 const {view,platform}=await workspaceView(t,true,false,{opportunityId:'opp_1',intent:'task'});
 await expectEventually(view,()=>view.nodes().some(node=>node.type==='ConversationRoot'),'需求会话就绪');
 await view.prepareTurn();const root=view.nodes().find(node=>node.type==='ConversationRoot');
 const event={eventId:'missing-result-1',conversationId:'missing-result',executionId:'missing-result-1',turnId:'missing-result-1'};
 const item=sampleCatalog().items.find(item=>item.mode==='project');
 const suggest=async()=>{const source=await agentTool('read-quote',{scenario:root.props.scenario});return agentTool('suggest-quote',{basis:source.basis,initial:{mode:'project',currency:'CNY',patch:{title:'可恢复的首份报价',tax:'0',changes:[{action:'add',catalogItemId:item.line.id,quantity:'2'}]}}});};
 await view.conversationEvent('onTurnStarted',event);
 await view.conversationEvent('onToolCall',{...event,toolCallId:'first-result',tool:{kind:'app',key:'suggest-quote'},phase:'succeeded',result:await suggest()});
 await view.conversationEvent('onTurnFinished',{...event,status:'completed'});
 await expectEventually(view,()=>view.button('采用此报价')?.props.disabled===false,'首份候选可核对');
 await view.prepareTurn();const missing={...event,eventId:'missing-result-2',executionId:'missing-result-2',turnId:'missing-result-2'};
 await view.conversationEvent('onTurnStarted',missing);await view.conversationEvent('onTurnFinished',{...missing,status:'completed'});
 await expectEventually(view,()=>view.visibleButton('重新生成候选'),'没有新工具结果必须有明确恢复入口');
 assert.equal(view.button('采用此报价').props.disabled,true);assert.equal(await dispatch('draftGet'),null);
 view.pendingReferences.set('unsent',{id:'unsent',type:'quote-version',label:'尚未发送的引用',value:{}});
 await view.click('重新生成候选');const request=view.conversationRequests.at(-1);
 assert.ok(request.text.trim());assert.deepEqual(request.references,[]);assert.equal(view.pendingReferences.size,1);
 assert.equal(view.nodes().find(node=>node.type==='ConversationRoot').id,root.id);
 const recovered={...event,eventId:'missing-result-3',executionId:'missing-result-3',turnId:'missing-result-3'};
 await view.conversationEvent('onTurnStarted',recovered);
 await view.conversationEvent('onToolCall',{...recovered,toolCallId:'recovered-result',tool:{kind:'app',key:'suggest-quote'},phase:'succeeded',result:await suggest()});
 await view.conversationEvent('onTurnFinished',{...recovered,status:'completed'});
 await expectEventually(view,()=>view.button('采用此报价')?.props.disabled===false,'恢复后新候选才可采用');
 assert.equal(await dispatch('draftGet'),null);assert.equal(platform.state.records.length,0);assert.equal(platform.state.files.length,0);assert.equal(view.faults.length,0);
});
