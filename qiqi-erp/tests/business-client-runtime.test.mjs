import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/real-build.js';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import {buildCustomerLabor} from '../src/server/customer-labor-plan.ts';
import {laborFixture} from './helpers/customer-labor-fixture.mjs';
import {conferenceFixture} from './helpers/conference-labor-fixture.mjs';
import {applyConferenceLaborSimulation} from '../src/server/conference-labor-simulation.ts';

// 在独立目录运行正式 Compiler；虚构 binding 只满足本地构建，不上传或安装。
const directory = await mkdtemp(join(tmpdir(), 'qiqi-business-client-'));
let createClientApp;
try {
  await cp('src', join(directory, 'src'), { recursive: true });
  await cp('packages', join(directory, 'packages'), { recursive: true });
  await cp('package.json', join(directory, 'package.json'));
  await cp('node_modules', join(directory, 'node_modules'), { recursive: true, dereference: true });
  await mkdir(join(directory, '.zhike'));
  await writeFile(join(directory, '.zhike/project.json'), JSON.stringify({ schemaVersion: 1,
    platformEnvironment: 'http://127.0.0.1:8300', appId: '01M10M2VTTXY1TZGCEP9FAVJN2',
    organizationId: '01M10M2VTTXY1TZGCEP9FAVJN3', appSlug: 'qiqi-runtime-fixture' }));
  const bundle = await buildAppBundle({ projectDirectory: directory });
  const client = bundle.artifacts.find(artifact => artifact.kind === 'client');
  ({ createClientApp } = await import(`data:text/javascript;base64,${Buffer.from(client.bytes).toString('base64')}`));
} finally { await rm(directory, { recursive: true, force: true }); }

const summary = (count = 1, amount = 1000) => ({ recordId: 'account-1', source: 'qiqi', risk: 'healthy',
  riskLabel: '经营正常', currencyCode: 'CNY', projectCount: 1, contractCount: count, contractAmount: amount,
  invoicedAmount: 800, receivedAmount: 400, outstandingAmount: amount - 400, overdueAmount: 0,
  nextCollectionDate: '2026-11-01', asOfDate: '2026-10-07',
  contracts: Array.from({ length: count }, (_, index) => ({ id: `contract-${index + 1}`, name: `合同${index + 1}`,
    code: `HT-${index + 1}`, projectName: '交付项目', contractAmount: amount / count, receivedAmount: 400 / count,
    invoicedAmount:800/count,overdueAmount:0,outstandingAmount: (amount - 400) / count, dueDate: '2026-11-01', status: '回款中', billTypeId: null })) });

const financialFixture = value => {
  const projects = new Map();
  for (const c of value.contracts) if(c.projectId) {
    const previous=projects.get(c.projectId);
    const name=c.projectName?.trim() || c.projectCode?.trim();
    projects.set(c.projectId,{id:c.projectId,label:previous?.label && previous.label!==c.projectId ? previous.label : name || c.projectId,billTypeId:c.projectBillTypeId??null,direct:true,shared:false,ownershipUnknown:false,customerCount:1,progress:.5,
      currencies:[{currencyCode:'CNY',income:100000,reimburse:20000,payable:0,corporate:0,allocation:0,labor:10000,hours:12,investment:30000,laborUnpriced:false}],budgets:[]});
  }
  return {contractAmounts:value.contracts.map(c=>({contractId:c.id,projectId:c.projectId,currencyCode:'CNY',grossAmount:c.contractAmount,netAmount:100000})),recordId:value.recordId,status:'ready',asOf:'2026-10-12T08:00:00Z',currencies:[{currencyCode:'CNY',income:100000,invoice:value.invoicedAmount,receipt:value.receivedAmount,ledgerNet:null}],projects:[...projects.values()],
    sources:Object.fromEntries(['income','invoice','receipt','ledger','projects','projectContracts','projectIncome','reimburse','payable','corporate','allocation','allocationOut','labor','budget','budgetModels'].map(k=>[k,{status:'ready',count:1}])),costComplete:false,sharedCount:0,unassignedIncomeCount:0,notes:['已归集投入不等于完整净利润']};
};
function fixture(invoke, erp = async () => ({ status: 'not-configured' }), expenses = async (_, args) => ({
  recordId: args[0].recordId, asOf: '2026-10-12T07:00:00Z', coverage: 'project-reimbursements-only', status: 'ready', projects: [],
}), financial = null) {
  let lastSummary;
  const trees = new Map(), errors = [], calls = [], financialCalls = [], hostCalls = [];
  const guest = createGuestRuntime(createClientApp, message => {
    if (message.type === 'ui_patch') trees.set(message.viewId, applyTreePatch(trees.get(message.viewId) ?? emptyTree(), message.patch));
    if (message.type === 'extension_error') errors.push(message);
  }, { invokeHost: async (operation, input) => { hostCalls.push({ operation, input }); return null; }, currentUser: { workspaceMemberId: 'member-1', displayName: '测试成员', primaryEmailAddress: 'member@example.com', avatarUrl: null }, invokeServerFunction: (entry, args, owner) => { if(entry === 'server/functions/read-customer-financial-detail') { financialCalls.push({entry,args,owner}); return financial ? financial(entry,args,owner) : Promise.resolve(financialFixture(lastSummary)); } calls.push({ entry, args, owner }); if(entry === 'server/functions/read-customer-business') return Promise.resolve(invoke(entry,args,owner)).then(value=>{lastSummary=value;return value;}); if (entry === 'server/functions/read-operating-map') return Promise.all([invoke(entry, [{ directoryOnly: true }], owner), erp(entry, [], owner).then(value => ({ value }), () => ({ failed: true }))]).then(([directory, source]) => ({ directory, erp: source.value ?? null, erpFailed: source.failed === true }));
    if (entry === 'server/functions/read-customer-project-expenses') return expenses(entry, args, owner);
    if (entry === 'server/functions/read-operating-summary') return invoke(entry, [{}], owner);
    if (entry === 'server/functions/read-operating-workbench') return Promise.resolve(invoke(entry, args, owner)).then(value => ({ ...value, items: value.items.filter(c => c.id === args[0].recordId) }));
    return entry === 'server/functions/read-operating-erp' ? erp(entry, args, owner) : invoke(entry, args, owner); } });
  const text = (view = 'business') => Object.values(trees.get(view)?.nodes ?? {}).filter(node => node.type === 'TextValue').map(node => node.props.text).join(' ');
  const nodeText = (node, tree) => node.type === 'TextValue' ? node.props.text : node.children.map(id => nodeText(tree.nodes[id], tree)).join('');
  const button = label => {
    const tree = trees.get('business');
    return Object.values(tree.nodes).find(node => ['Button', 'button'].includes(node.type) && (node.props.label === label || node.props['aria-label'] === label || nodeText(node, tree).trim() === label));
  };
  return { guest, trees, errors, calls, financialCalls, hostCalls, text, button,
    click: label => { const node = button(label); assert.ok(node, `缺少操作：${label}`); return guest.dispatch('business', node.props.onClick.callbackId, [], label); },
    mount: () => guest.mount('business', 'qiqi-contract-payment-tab', { object: 'accounts', recordId: 'account-1' }),
    async until(condition) { const deadline = Date.now() + 2000; while (!condition() && Date.now() < deadline) await setTimeout(5); assert.ok(condition(), '受控 UI 未进入预期状态'); },
  };
}

test('三张客户 Widget 共享同次读取并通过正式 SDK 与 Host 树合同', async () => {
  const e = fixture(async () => summary());
  try {
    for (const key of ['qiqi-business-overview', 'qiqi-invoice-overview', 'qiqi-payment-overview']) e.guest.mount(key, key, { object: 'accounts', recordId: 'account-1' });
    await e.until(() => e.text('qiqi-payment-overview').includes('400'));
    assert.equal(e.calls.length, 1);
    assert.equal(e.calls[0].entry, 'server/functions/read-customer-business');
    assert.deepEqual(e.calls[0].args, [{ object: 'accounts', recordId: 'account-1', forceRefresh: false }]);
    assert.match(e.text('qiqi-business-overview'), /1,000/);
    assert.match(e.text('qiqi-invoice-overview'), /800/);
    assert.deepEqual(e.errors, []);
  } finally { for (const key of ['qiqi-business-overview', 'qiqi-invoice-overview', 'qiqi-payment-overview']) e.guest.unmount(key); }
});

test('刷新期间不冒充新结果，失权失败清除旧金额，重试后展示新事实', async () => {
  let reject;
  const e = fixture(() => e.calls.length === 1 ? Promise.resolve(summary()) : e.calls.length === 2
    ? new Promise((_, fail) => { reject = fail; }) : Promise.resolve(summary(1, 2000)));
  try {
    e.mount();
    await e.until(() => e.text().includes('1,000'));
    const refreshing = safeClick(e, '刷新客户经营');
    await e.until(() => e.calls.length === 2);
    await e.until(() => !e.text().includes('1,000'));
    reject(new Error('account_read_failed'));
    await refreshing;
    await e.until(() => e.text().includes('记录权限'));
    assert.ok(!e.text().includes('1,000'));
    await safeClick(e, '重新读取');
    await e.until(() => e.text().includes('2,000'));
    assert.ok(!e.text().includes('记录权限'));
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('超过 20 份合同可以翻页核查，翻页不重取或更改经营汇总', async () => {
  const e = fixture(async () => summary(21));
  try {
    e.mount();
    await e.until(() => e.button('合同与回款'));
    await safeClick(e, '合同与回款');
    await e.until(() => e.text().includes('合同20'));
    assert.ok(!e.text().includes('合同21'));
    await safeClick(e, '下一页');
    await e.until(() => e.text().includes('合同21'));
    assert.ok(!e.text().includes('合同20'));
    assert.ok(e.button('下一页').props.disabled);
    await safeClick(e, '上一页');
    await e.until(() => e.text().includes('合同20'));
    assert.equal(e.calls.length, 1);
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('CO-VIS-011 合并展示边界后合同分页与搜索不被迟到财务重置',async()=>{
 const b=summary(21);
 for(const mode of ['page','query']){
  let finish;
  const e=fixture(async()=>b,undefined,undefined,()=>new Promise(resolve=>{finish=resolve;}));
  const search=()=>Object.values(e.trees.get('business').nodes).find(n=>n.type==='SearchInput'&&n.props.label==='搜索合同或项目');
  const lens=()=>Object.values(e.trees.get('business').nodes).find(n=>n.type==='FilterSelect'&&n.props.label==='收入投入观察范围');
  try{
   e.mount();await e.until(()=>finish);await safeClick(e,'合同与回款');await e.until(()=>search());
   if(mode==='page'){await safeClick(e,'下一页');await e.until(()=>e.button('合同21'));}
   else {await e.guest.dispatch('business',search().props.onValueChange.callbackId,['合同21']);await e.until(()=>search().props.value==='合同21');}
   finish(financialFixture(b));await e.until(()=>lens());assert.ok(e.button('合同21'));assert.ok(!e.button('合同20'));
   if(mode==='query')assert.equal(search().props.value,'合同21');
   assert.equal(e.financialCalls.length,1);assert.equal(e.hostCalls.length,0);assert.deepEqual(e.errors,[]);
  }finally{e.guest.unmount('business');}
 }
});

test('项目名称优先、编码兜底，无项目只显示普通文本且不提供跳转', async () => {
  const value = summary(3);
  Object.assign(value.contracts[0], { projectId: 'project-1', projectBillTypeId: 'project-bill',
    projectCode: null, projectName: '交付项目', name: '设备供货合同' });
  Object.assign(value.contracts[1], { projectId: 'project-2', projectBillTypeId: null,
    projectCode: 'XM-2', projectName: ' ', name: ' ' });
  Object.assign(value.contracts[2], { projectId: null, projectCode: null, projectName: '无项目' });
  const e = fixture(async (entry, args) => entry.endsWith('create-qiqi-record-url')
    ? { url: `https://app2.77hub.com/tenant/app?objectId=${args[0].objectId}` } : value);
  try {
    e.mount(); await e.until(() => e.button('合同与回款'));
    await safeClick(e, '合同与回款'); await e.until(() => e.button('设备供货合同'));
    assert.ok(e.button('交付项目')); assert.ok(e.button('XM-2')); assert.ok(e.button('HT-2'));
    assert.ok(!e.button('HT-1'));
    assert.ok(e.text().includes('-')); assert.ok(!e.button('-')); assert.ok(!e.button('无项目'));
    await safeClick(e, '交付项目'); await e.until(() => e.hostCalls.length === 1);
    await e.until(() => !e.button('交付项目').props.pending);
    await safeClick(e, '设备供货合同'); await e.until(() => e.hostCalls.length === 2);
    assert.deepEqual(e.calls.slice(1).map(c => c.args[0]), [
      { objectType: 'Project', objectId: 'project-1', billTypeId: 'project-bill' },
      { objectType: 'ArContract', objectId: 'contract-1', billTypeId: null },
    ]);
    assert.deepEqual(e.hostCalls, [
      { operation: 'openExternalUrl', input: { url: 'https://app2.77hub.com/tenant/app?objectId=project-1' } },
      { operation: 'openExternalUrl', input: { url: 'https://app2.77hub.com/tenant/app?objectId=contract-1' } },
    ]);
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('客户汇总收入与合同收款保持各自范围，四页复用同次明细且不写ERP',async()=>{
 const b=summary(1,600000);Object.assign(b,{receivedAmount:90000,invoicedAmount:40000,outstandingAmount:510000});
 Object.assign(b.contracts[0],{projectId:'p1',projectName:'崇实-交付'});
 const e=fixture(async()=>b);
 try{e.mount();await e.until(()=>e.text().includes('90,000'));
 const chart=()=>Object.values(e.trees.get('business').nodes).find(n=>n.props['aria-label']?.startsWith('合同总额'));
 assert.match(chart().props['aria-label'],/600,000.*40,000.*90,000.*510,000/);
 await safeClick(e,'成本与投入');await e.until(()=>e.text().includes('其他已投入'));assert.ok(e.text().includes('20,000'));assert.ok(e.text().includes('10,000'));
 await safeClick(e,'项目与交付');await e.until(()=>e.text().includes('任务完成率'));
 await safeClick(e,'合同与回款');await e.until(()=>e.button('合同1'));
 assert.equal(e.calls.length,1);assert.equal(e.financialCalls.length,1);assert.deepEqual(e.hostCalls,[]);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});

test('不可见经营快照不展示零金额图或冒充没有合同', async () => {
  const e = fixture(async () => ({ ...summary(0, 0), dataVisibility: 'not-visible' }));
  try {
    e.mount(); await e.until(() => e.text().includes('当前人员没有可见经营数据'));
    assert.ok(!Object.values(e.trees.get('business').nodes).some(node => node.props.role === 'img'));
    await safeClick(e, '合同与回款');
    assert.ok(!e.text().includes('¥0'));
    assert.equal(e.calls.length, 1);
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('项目分组保留同项目中缺少名称编码的合同，名称从可用资料补齐', async () => {
  const value = summary(2, 600000);
  Object.assign(value.contracts[0], { projectId: 'project-1', projectName: '', projectCode: null });
  Object.assign(value.contracts[1], { projectId: 'project-1', projectName: '交付项目', projectCode: 'XM-1' });
  const e = fixture(async () => value);
  try {
    e.mount(); await e.until(() => e.button('项目与交付'));
    await safeClick(e, '项目与交付'); await e.until(() => e.text().includes('任务完成率'));
    await safeClick(e,'合同与回款');await e.until(()=>e.button('合同1')&&e.button('合同2'));
    assert.ok(e.button('交付项目'));
    assert.match(e.text(), /600,000/);
    assert.equal(e.calls.length, 1);
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('财务迟到、错误客户响应和共享项目不生成客户毛利，页签不重复取数',async()=>{
  let finish;
  const value=summary();value.contracts[0].projectId='p1';
  const e=fixture(async()=>value,undefined,undefined,()=>new Promise(resolve=>{finish=resolve}));
  try{
    e.mount();await e.until(()=>finish);await safeClick(e, '合同与回款');await e.until(()=>e.button('合同1'));
    const d=financialFixture(value);d.sharedCount=1;d.projects[0].shared=true;d.projects[0].customerCount=3;
    finish(d);await safeClick(e, '经营概况');await e.until(()=>e.text().includes('预估利润'));
    const graph=Object.values(e.trees.get('business').nodes).find(n=>n.props['aria-label']?.startsWith('已确认收入'));
    assert.match(graph.props['aria-label'],/预估利润未核定/);
    assert.ok(e.text().includes('未核定'));
    assert.ok(!Object.values(e.trees.get('business').nodes).some(n=>n.props.type==='range'));
    assert.equal(e.financialCalls.length,1);assert.deepEqual(e.errors,[]);
    e.guest.unmount('business');
    const late=fixture(async()=>value,undefined,undefined,()=>new Promise(resolve=>{finish=resolve}));
    late.mount();await late.until(()=>late.financialCalls.length===1);finish({...d,recordId:'other-account'});
    await late.until(()=>late.text().includes('经营明细未能读取'));assert.ok(!late.text().includes('共享项目只显示项目数据'));
    late.guest.unmount('business');
  }finally{e.guest.unmount('business');}
});

const operatingDirectory = () => ({ items: Array.from({ length: 27 }, (_, i) => ({ id: `account-${i + 1}`,
  name: `经营客户${String(i + 1).padStart(2, '0')}`, ownerId: null, activityCount: 2, lastActivityAt: null,
  nextFollowupAt: null, overdueTaskCount: 0, contactCount: 2, openOpportunityCount: 0,
  context: null, actions: [] })), readAt: '2026-10-10', accessBasis: 'app-grant' });
const operatingBatch = directory => ({ ...directory, items: directory.items.map(c => ({ ...c,
  truth: { status: 'ready', reasons: [], facts: [{ title: `${c.name}已确认复盘时间`, evidenceSummary: null, occurredAt: '2026-10-09', evidenceRefs: [`ref-${c.id}`] }], currentState: null, ongoingStates: [], contactDynamics: [], hasMoreFacts: false, asOf: '2026-10-10' },
  events: [{ id: `task-${c.id}`, kind: 'task', title: '客户·销售经营跟进', body: '安排联合复盘', date: '2026-10-14', status: 'Todo' }],
  sourceStates: { task: 'ready', note: 'ready', activity: 'ready' }, pendingConditions: null, opportunityStatus: 'ready', quoteStatus: 'ready', opportunities: [{ id: `opportunity-${c.id}`, name: `${c.name}后续合作`, amount: 60000, stage: '需求确认', description: '共同核对合作范围', closeDate: null, quotes: [] }],
})) });
const invokeOperating = async (entry, args) => entry.endsWith('read-operating-projects') ? { status: 'not-configured' } : entry.endsWith('read-operating-relationships') ? { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' } : args[0].directoryOnly ? operatingDirectory() : operatingBatch(operatingDirectory());
const safeClick = async (e, label) => {
  const before = e.button(label); assert.ok(before);
  try { await e.click(label); } catch (error) { if (error.message !== 'runtime_callback_expired') throw error;
    assert.ok(!Object.values(e.trees.get('business').nodes).some(n => n.id === before.id && n.props.onClick?.callbackId === before.props.onClick.callbackId)); }
};
test('正式 Compiler/Guest 从项目展开合同及各自计划，动态子组件操作能完成且不串合同', async () => {
  const project = { recordId: 'project-1', customerRecordId: 'account-1', projectName: '正式项目甲', projectCode: 'XM001', currency: 'CNY', originKey: 'org1', snapshotBatchId: 'batch1', contractAmount: 300, receivedAmount: 30, outstandingAmount: 270 };
  let releaseFinancial, expanding;
  const e = fixture(async (entry, args) => {
    if (entry.endsWith('read-operating-projects')) return { status: 'ready', sourceId: 'source1', items: [project] };
    if (entry.endsWith('read-operating-financial-detail')) {
      const input = args[0];
      assert.equal(input.recordId, 'account-1'); assert.equal(input.projectId, 'project-1');
      if (input.kind === 'contract') await new Promise(resolve => { releaseFinancial = resolve; });
      return { total: input.kind === 'contract' ? 2 : 1, nextCursor: null, items: input.kind === 'contract'
        ? [1, 2].map(index => ({ snapshot_key: `contract-${index}`, entity_id: `contract-${index}`, name: `正式合同${index}`, code: `HT00${index}`, amount: index * 100, received: index * 10, outstanding: index * 90 }))
        : [{ snapshot_key: `plan-${input.contractId}`, entity_id: `plan-${input.contractId}`, business_date: input.contractId === 'contract-1' ? '2026-10-18' : '2026-11-20', amount: 100, received: 10, outstanding: 90 }] };
    }
    return invokeOperating(entry, args);
  }, async () => ({ status: 'ready', sourceId: 'source1', items: [{ accountId: 'account-1', recordId: 'header-1', contractGross: 300, projectCount: 1, snapshotDate: '2026-10-13' }] }));
  try {
    e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } });
    await e.until(() => e.button('进入客户经营'));
    await safeClick(e, '进入客户经营');
    await e.until(() => e.button('展开本项合同'));
    let acknowledged = false;
    expanding = safeClick(e, '展开本项合同').then(() => { acknowledged = true; });
    await e.until(() => releaseFinancial);
    await setTimeout(40);
    assert.equal(acknowledged, true, '按钮事件应先完成，慢读取由仍存活的页面状态承载');
    assert.ok(e.text().includes('正在读取'));
    releaseFinancial(); await expanding; await e.until(() => e.text().includes('正式合同1'));
    await safeClick(e, '展开收款计划'); await e.until(() => e.text().includes('2026-10-18'));
    await safeClick(e, '展开收款计划'); await e.until(() => e.text().includes('2026-11-20'));
    assert.deepEqual(e.calls.filter(call => call.entry.endsWith('read-operating-financial-detail')).map(call => [call.args[0].kind, call.args[0].contractId ?? null]), [['contract', null], ['settlement', 'contract-1'], ['settlement', 'contract-2']]);
    assert.deepEqual(e.errors, []);
  } finally { releaseFinancial?.(); await expanding; e.guest.unmount('business'); }
});
test('客户经营真实 Compiler/Guest 保留27客户入口，索引翻页不重读来源', async () => {
 const e = fixture(invokeOperating);
 try {
  e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => e.text().includes('经营客户12'));
  assert.match(e.text(), /27\s+位 · 包括零值与未覆盖/); assert.ok(!e.text().includes('经营客户13'));
  await safeClick(e, '下一页客户'); await e.until(() => e.text().includes('经营客户24'));
  await safeClick(e, '下一页客户'); await e.until(() => e.text().includes('经营客户27'));
  assert.ok(e.button('下一页客户').props.disabled);
  assert.equal(e.calls.filter(c => c.entry !== 'server/functions/read-operating-erp').length, 2); assert.deepEqual(e.errors, []);
 } finally { e.guest.unmount('business'); }
});
test('刷新根客户读取失权清除旧列表与旧金额', async () => {
  let phase = 'initial'; const e = fixture(async (...args) => { if (phase === 'revoked') throw new Error('permission_changed'); return invokeOperating(...args); });
  try { e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => e.text().includes('经营客户01已确认复盘时间'));
    phase = 'revoked'; await safeClick(e, '刷新资料'); await e.until(() => e.text().includes('客户组合地图暂未读取成功'));
    assert.ok(!e.text().includes('经营客户01')); assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});
test('基础目录先到，批量来源补齐保持客户索引身份', async () => {
  let finish; const directory = operatingDirectory(); const e = fixture(async (_, args) => args[0].directoryOnly ? directory : new Promise(resolve => { finish = () => resolve(operatingBatch(directory)); }));
  try { e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => finish && e.text().includes('经营客户12'));
    assert.match(e.text(), /正在补充经营进展/); assert.ok(!e.text().includes('暂无匹配的待执行任务'));
    const indexButtons = () => Object.values(e.trees.get('business').nodes).filter(n => n.type === 'button' && n.props['aria-pressed'] !== undefined && n.children.some(id => e.trees.get('business').nodes[id]?.type === 'span')); const ids = indexButtons().map(n => n.id);
    finish(); await e.until(() => e.text().includes('经营客户01已确认复盘时间'));
    assert.deepEqual(indexButtons().map(n => n.id), ids);
    assert.equal(e.calls.filter(c => c.entry !== 'server/functions/read-operating-erp').length, 2); assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});
test('独立 CRM 来源不可用保留当前获权客户；离开页面后迟到数据不重挂', async () => {
  const directory = operatingDirectory(), batch = operatingBatch(directory); batch.items.forEach(c => { c.truth.status = 'unavailable'; c.truth.facts = []; c.sourceStates.task = 'denied'; c.events = []; });
  const e = fixture(async (entry, args) => entry.endsWith('read-operating-projects') ? { status: 'not-configured' } : entry.endsWith('read-operating-relationships') ? { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' } : args[0].directoryOnly ? directory : batch);
  try { e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => e.text().includes('经营客户01')); await safeClick(e, '进入客户经营'); await e.until(() => e.text().includes('业务事实暂不可用')); await safeClick(e, '双方关系'); await e.until(() => e.text().includes('本项责任尚待核验'));
    assert.ok(e.text().includes('经营客户01')); await safeClick(e, '并行合作'); assert.match(e.text(), /业务事实暂不可用/); assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
  let finish; const left = fixture(async (_, args) => args[0].directoryOnly ? directory : new Promise(resolve => { finish = () => resolve(operatingBatch(directory)); }));
  left.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await left.until(() => finish); left.guest.unmount('business'); const closed = left.trees.get('business'); finish(); await setTimeout(20);
  assert.equal(left.trees.get('business'), closed); assert.equal(Object.keys(closed.nodes).length, 0); assert.deepEqual(left.errors, []);
});
test('目录与完整批次身份变化拒绝合并，移除旧客户和加载状态', async () => {
  const directory = operatingDirectory(); for (const change of ['missing', 'extra', 'duplicate']) {
    const batch = operatingBatch(directory); if (change === 'missing') batch.items.pop(); else if (change === 'extra') batch.items.push({ ...batch.items[0], id: 'outside', name: '范围外客户' }); else batch.items.push(batch.items[0]);
    const e = fixture(async (entry, args) => entry.endsWith('read-operating-projects') ? { status: 'not-configured' } : entry.endsWith('read-operating-relationships') ? { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' } : args[0].directoryOnly ? directory : batch);
    try { e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => e.text().includes('客户读取范围已变化'));
      assert.ok(!e.text().includes('经营客户01')); assert.ok(!e.text().includes('范围外客户')); assert.deepEqual(e.errors, []);
    } finally { e.guest.unmount('business'); }
  }
});
test('管理者逐项合作与客户背景分开，双方关系按需一次读取后复用', async () => {
  const directory = operatingDirectory(), batch = operatingBatch(directory);
  batch.items[0].events.push({ id: 'activity-1', kind: 'activity', title: '客户会议', body: '共同讨论验收与付款安排', date: '2026-09-24', status: null });
  const e = fixture(async (entry, args) => entry.endsWith('read-operating-projects') ? { status: 'not-configured' } : entry.endsWith('read-operating-relationships') ? { contacts: [], owner: null, contactStatus: 'ready', ownerStatus: 'ready' } : args[0].directoryOnly ? directory : batch);
  try { e.guest.mount('business', 'customer-operations', { params: { space: 'cooperation', accountId: 'account-1' } }); await e.until(() => e.text().includes('经营客户01已确认复盘时间'));
    assert.match(e.text(), /经营客户01已确认复盘时间/); assert.ok(Object.values(e.trees.get('business').nodes).some(n => n.type === 'ZhikeLink' && n.props.destination.object === 'opportunities' && n.props.destination.recordId === 'opportunity-account-1'));
    const sourceReads = () => e.calls.filter(c => c.entry.endsWith('read-operating-map') || c.entry.endsWith('read-operating-workbench') || c.entry.endsWith('read-operating-summary')).length;
    const count = sourceReads();
    await safeClick(e, '双方关系'); await e.until(() => e.text().includes('本项责任尚待核验'));
    await safeClick(e, '并行合作'); await e.until(() => e.text().includes('共同核对合作范围'));
    await safeClick(e, '双方关系'); await e.until(() => e.text().includes('本项责任尚待核验'));
    assert.equal(sourceReads(), count); assert.equal(e.calls.filter(c => c.entry.endsWith('read-operating-relationships')).length, 1); assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('客户经营关联配置表单满足真实 Host 长度合同，切换设置页不终止 Runtime', async () => {
  const e = fixture(async entry => {
    if (entry === 'server/functions/read-sync-status') return { enabled: false, state: 'disabled' };
    if (entry === 'server/functions/read-operating-index') return { revision: 0, customerCount: 0 };
    throw new Error(`unexpected_function:${entry}`);
  });
  try {
    e.guest.mount('business', 'settings', {});
    await e.until(() => e.text().includes('客户经营'));
    const tabs = Object.values(e.trees.get('business').nodes).find(node => node.type === 'Tabs');
    assert.ok(tabs?.props.onValueChange);
    await e.guest.dispatch('business', tabs.props.onValueChange.callbackId, ['operations'], 'switch-operations');
    await e.until(() => e.text().includes('已配置 0 个客户'));
    assert.ok(Object.values(e.trees.get('business').nodes).some(node => node.type === 'Form'));
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('离开客户后迟到读取不会重新挂载或更新已关闭视图', async () => {
  let finish;
  const e = fixture(() => new Promise(resolve => { finish = resolve; }));
  e.mount();
  await e.until(() => e.calls.length === 1);
  e.guest.unmount('business');
  const closed = e.trees.get('business');
  finish(summary());
  await setTimeout(20);
  assert.equal(e.trees.get('business'), closed);
  assert.equal(Object.keys(closed.nodes).length, 0);
  assert.deepEqual(e.errors, []);
});

test('同一客户的三卡与明细一起刷新、清除失权快照并恢复', async () => {
  const widgets = ['qiqi-business-overview', 'qiqi-invoice-overview', 'qiqi-payment-overview'];
  let phase = 'initial', reject;
  const e = fixture(() => phase === 'refresh' ? new Promise((_, fail) => { reject = fail; })
    : Promise.resolve(summary(1, phase === 'retry' ? 2000 : 1000)));
  try {
    for (const key of widgets) e.guest.mount(key, key, { object: 'accounts', recordId: 'account-1' });
    e.mount();
    await e.until(() => e.text().includes('1,000') && e.text(widgets[0]).includes('1,000'));
    phase = 'refresh';
    const widget = Object.values(e.trees.get(widgets[0]).nodes).find(node => node.type === 'WidgetTextWidget');
    const refreshing = e.guest.dispatch(widgets[0], widget.props.onTrigger.callbackId, [], 'refresh-widget');
    await e.until(() => reject);
    await e.until(() => !e.text().includes('1,000') && !e.text(widgets[0]).includes('1,000')
      && !e.text(widgets[1]).includes('800') && !e.text(widgets[2]).includes('400'));
    reject(new Error('account_read_failed'));
    await refreshing;
    await e.until(() => [ 'business', ...widgets ].every(view => e.text(view).includes('记录权限')));
    phase = 'retry';
    await safeClick(e, '重新读取');
    await e.until(() => e.text().includes('2,000') && e.text(widgets[0]).includes('2,000'));
    assert.equal(e.calls.length, 3);
    assert.deepEqual(e.errors, []);
  } finally { for (const view of ['business', ...widgets]) e.guest.unmount(view); }
});

test('旧客户迟到响应不覆盖另一客户的共享读取结果', async () => {
  let finish;
  const e = fixture((_, args) => args[0].recordId === 'account-1' ? new Promise(resolve => { finish = resolve; })
    : Promise.resolve({ ...summary(1, 2000), recordId: 'account-2' }));
  try {
    e.mount();
    await e.until(() => finish);
    e.guest.unmount('business');
    e.guest.mount('second', 'qiqi-contract-payment-tab', { object: 'accounts', recordId: 'account-2' });
    await e.until(() => e.text('second').includes('2,000'));
    finish(summary());
    await setTimeout(20);
    assert.ok(e.text('second').includes('2,000'));
    // 图轴中间刻度可能恰为旧金额，核验业务指标而不是整棵树中的数字文字。
    const tree=e.trees.get('second');
    const metrics=Object.values(tree.nodes).find(n=>n.props.role==='img'&&n.props['aria-label']?.startsWith('合同总额'));
    assert.ok(metrics);assert.ok(metrics.props['aria-label'].includes('2,000'));assert.ok(!metrics.props['aria-label'].includes('1,000'));
    assert.equal(e.calls.length, 2);
    assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('second'); }
});

test('ERP与CRM独立补齐，失权刷新清除旧金额而不影响当前获权客户', async () => {
  const directory = operatingDirectory(), batch = operatingBatch(directory); let finish, deny = false;
  const e = fixture(invokeOperating, () => deny ? Promise.reject(new Error('source_revoked')) : new Promise(resolve => { finish = resolve; }));
  try { e.guest.mount('business', 'customer-operations', { params: { space: 'portfolio' } }); await e.until(() => finish);
    assert.equal(e.calls.length, 1, '首屏不与明细或报价请求争用资源');
    finish({ status: 'ready', items: directory.items.map(c => ({ accountId: c.id, recordId: `r-${c.id}`, customerCode: `ERP-${c.id}`, snapshotDate: '2026-10-09', contractStatus: '正常', contractGross: 300000, received: 200000, outstanding: 0, overdueReceivables: 0, overdueProjects: 0, projectCount: 1 })) });
    await e.until(() => e.text().includes('30 万元')); deny = true; await safeClick(e, '刷新资料'); await e.until(() => e.text().includes('ERP 来源未能读取') && e.text().includes('经营客户01已确认复盘时间'));
    assert.ok(!e.text().includes('30 万元')); assert.deepEqual(e.errors, []);
  } finally { e.guest.unmount('business'); }
});

test('CO-VIS-005 真实Guest跨页签范围保留、计划事件展开、未知预测不生成利润',async()=>{
 const financial=value=>({...financialFixture(value),forward:{asOfDate:'2026-10-12',receipts:{future:21200,overdue:881840,unscheduled:786000,undated:0,outstanding:1689040},events:[
 {id:'stage:s1',kind:'stage',label:'方案设计',projectId:'project-a',projectLabel:'庚坊项目',plannedStart:'2026-08-29',plannedFinish:'2026-10-07',actualStart:null,actualFinish:null,amount:null,contractId:null,stageId:'s1',status:'TaskStatus.todo'},
 {id:'receipt:r1',kind:'receipt',label:'阳光第三期',projectId:'project-b',projectLabel:'阳光项目',plannedStart:null,plannedFinish:'2026-12-01',actualStart:null,actualFinish:null,amount:21200,contractId:'contract-1',stageId:null,status:'计划收款'}],
 sources:Object.fromEntries(['plans','stages','tasks','resources'].map(k=>[k,{status:'ready',count:1}])),forecast:{futureHours:null,remainingLaborCost:null,futureIncome:null,otherRemainingCost:null,surplus:null},notes:[]}});
 const e=fixture(async()=>summary(1,2033940),undefined,undefined,async()=>financial(summary(1,2033940)));
 try{
 e.mount();await e.until(()=>e.text().includes('21,200'));
 assert.equal(financial(summary(1,2033940)).forward.receipts.unscheduled,786000);
 await safeClick(e,'项目与交付');await e.until(()=>e.button('查看阶段计划：方案设计，2026-10-07'));await safeClick(e, '查看阶段计划：方案设计，2026-10-07');await e.until(()=>e.text().includes('计划开始'));
 assert.ok(e.text().includes('2026-08-29'));assert.ok(e.text().includes('未记录'));
 await safeClick(e, '关闭计划详情');
 for(const tab of ['项目与交付','合同与回款','成本与投入','经营概况']){
 await safeClick(e, tab);await e.until(()=>Object.values(e.trees.get('business').nodes).some(n=>n.type==='FilterSelect'&&n.props.value==='customer'));
 if(tab==='合同与回款'||tab==='经营概况')assert.ok(e.text().includes('2,033,940'));assert.equal(e.financialCalls.length,1);
 }
 await safeClick(e, '成本与投入');await e.until(()=>e.text().includes('人工投入'));assert.ok(e.text().includes('未核定'));
 assert.ok(!e.text().includes('180.00'));assert.deepEqual(e.errors,[]);assert.equal(e.hostCalls.length,0);
 }finally{e.guest.unmount('business');}
});

test('CO-VIS-006 正式Compiler/Guest按真实labor DTO呈现资金和投入分段、任务人员明细；缺工价不输出完整成本和利润',async()=>{
 const b=summary(1,226000);Object.assign(b,{receivedAmount:67800,outstandingAmount:158200,invoicedAmount:113000});b.contracts[0].projectId='p1';
 let missing=false;
 const financial=()=>{const f=laborFixture();if(missing)f.sources.laborRanks.rows[1].laborCostHour=null;const labor=buildCustomerLabor(f),d=financialFixture(b);
  Object.assign(d.projects[0].currencies[0],{labor:56000,hours:80,reimburse:14000,investment:70000,income:80000});d.currencies[0].income=80000;
  return {...d,forward:{asOfDate:f.asOfDate,receipts:{future:135600,overdue:22600,unscheduled:0,undated:0,outstanding:158200},events:[],sources:{},labor,
    forecast:{futureHours:labor.remainingHours,remainingLaborCost:labor.remainingCost,futureIncome:null,otherRemainingCost:null,surplus:null},notes:[]}};
 };
 const e=fixture(async()=>b,undefined,undefined,async()=>financial());
 try{
  e.mount();await e.until(()=>(e.text().includes('78,400')||e.text().includes('7.84万')));
  assert.ok((e.text().includes('70,000')||e.text().includes('7万')));assert.ok(e.text().includes('67,800'));assert.ok(Object.values(e.trees.get('business').nodes).some(n=>n.props.role==='img'&&n.props['aria-label']?.startsWith('合同总额')&&n.props['aria-label'].includes('158,200')));
  await safeClick(e,'成本与投入');await e.until(()=>e.text().includes('任务资源安排'));
  assert.ok(e.text().includes('120'));assert.ok(e.text().includes('经理'));assert.ok(Object.values(e.trees.get('business').nodes).some(n=>n.props['aria-label']==='人工金额投入进度'&&n.props['aria-valuenow']===56000/134400*100));
  await safeClick(e,'项目与交付');await e.until(()=>e.text().includes('开发'));
  assert.equal(e.financialCalls.length,1);assert.equal(e.hostCalls.length,0);
  missing=true;await safeClick(e,'刷新客户经营');await e.until(()=>e.financialCalls.length===2&&!(e.text().includes('78,400')||e.text().includes('7.84万')));
  await safeClick(e,'成本与投入');await e.until(()=>e.text().includes('任务资源安排'));
  assert.ok(e.text().includes('120'));assert.ok(e.text().includes('未核定'));assert.ok(!(e.text().includes('78,400')||e.text().includes('7.84万')));assert.ok(!e.text().includes('30,000'));
  const amountProgress=Object.values(e.trees.get('business').nodes).find(n=>n.props.role==='progressbar'&&n.props['aria-label']==='人工金额投入进度');assert.equal(amountProgress.props['aria-valuenow'],undefined);
  const personProgress=Object.values(e.trees.get('business').nodes).filter(n=>n.props['aria-label']?.endsWith('人工成本投入'));assert.ok(personProgress.length>0);assert.ok(personProgress.every(n=>n.props['aria-valuenow']===undefined),'实际人员明细未读取时不显示伪零投入');
  assert.equal(e.hostCalls.length,0);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});


test('CO-VIS-007 正式Guest选择大会项目按瀑布扣减56000+472000，四页同步项目范围且没有关联合同不虚构收入',async()=>{
 const b=summary(1,600000);Object.assign(b,{receivedAmount:90000,outstandingAmount:510000,invoicedAmount:40000});b.contracts[0].projectId='original-project';
 const f=conferenceFixture(),pid=f.projects[0].id;
 const base=buildCustomerLabor(f),labor=applyConferenceLaborSimulation({recordId:'01M4G1WX4W4NPXS9V99FSS8TG1',erpCustomerId:'WC45VE642AT0009',currencyCode:'CNY'},f.projects,f.sources,base);
 const d=financialFixture(b);d.projects.push({...d.projects[0],id:pid,label:'中国华能业务系统实施与交付',currencies:[{...d.projects[0].currencies[0],labor:56000,hours:80,reimburse:0,investment:56000,income:0}]});
 labor.projects.push({projectId:d.projects[0].id,projectLabel:'原项目',shared:false,remainingCost:null,remainingHours:null,rows:[],issues:['计划缺失']});labor.remainingCost=null;labor.remainingHours=null;
 d.forward={asOfDate:f.asOfDate,events:[],receipts:null,sources:{},labor,forecast:{futureHours:null,remainingLaborCost:null,futureIncome:null,otherRemainingCost:null,surplus:null},notes:[]};
 const e=fixture(async()=>b,undefined,undefined,async()=>d);
 try{
 e.mount();await e.until(()=>e.text().includes('预估利润')&&(e.text().includes('472,000')||e.text().includes('47.2万')));
 const selector=Object.values(e.trees.get('business').nodes).find(n=>n.type==='FilterSelect'&&n.props.label==='收入投入观察范围');
 await e.guest.dispatch('business',selector.props.onValueChange.callbackId,[pid]);
 await e.until(()=>(e.text().includes('56,000')||e.text().includes('5.6万'))&&(e.text().includes('472,000')||e.text().includes('47.2万')));
 assert.ok((e.text().includes('472,000')||e.text().includes('47.2万')));assert.ok(e.text().includes('未核定'));assert.ok(!e.text().includes('510,000'));assert.ok(!e.text().includes('90,000'));assert.ok(e.text().includes('¥0'));
 const graph=Object.values(e.trees.get('business').nodes).find(n=>n.props.role==='img'&&n.props['aria-label']?.startsWith('已确认收入'));
 assert.match(graph.props['aria-label'],/预估利润未核定/);
 assert.match(graph.props['aria-label'],/已确认收入¥0/);
 assert.equal(e.financialCalls.length,1);
 await safeClick(e,'项目与交付');await e.until(()=>e.text().includes('任务资源安排'));assert.ok(e.text().includes('预计剩余人工'));
 assert.equal(e.financialCalls.length,1);assert.equal(e.hostCalls.length,0);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});


test('CO-VIS-008 二期无收入确认仍显示合同无税预计收入；首款不计收入，缺标的或金额不匹配时阻断预估利润',async()=>{
 const b=summary(1,800000);Object.assign(b,{receivedAmount:240000,outstandingAmount:560000,invoicedAmount:0});
 Object.assign(b.contracts[0],{projectId:'p1',contractAmount:800000,receivedAmount:240000,outstandingAmount:560000});
 let mode='ready';
 const detail=()=>{const d=financialFixture(b);d.currencies[0].income=0;d.currencies[0].receipt=240000;
  Object.assign(d.projects[0].currencies[0],{income:0,investment:56000,labor:56000,hours:80,reimburse:0});
  d.contractAmounts=mode==='missing'?null:[{contractId:b.contracts[0].id,projectId:'p1',currencyCode:'CNY',grossAmount:mode==='mismatch'?790000:800000,netAmount:754716.98}];
  d.forward={asOfDate:'2026-10-13',events:[],receipts:null,sources:{},labor:{projects:[{projectId:'p1',remainingCost:472000,remainingHours:704,simulation:{label:'大会工作日估算'}}],remainingCost:472000},forecast:{},notes:[]};
  return d;
 };
 const e=fixture(async()=>b,undefined,undefined,async()=>detail());
 try{
  e.mount();await e.until(()=>e.text().includes('226,716.98'));
  const chart=()=>Object.values(e.trees.get('business').nodes).find(n=>n.props['aria-label']?.startsWith('已确认收入'));
  assert.match(chart().props['aria-label'],/754,716.98.*56,000.*472,000.*226,716.98/);
  assert.ok(e.text().includes('240,000'));assert.ok(!e.text().includes('待核算'));
  for(const next of ['missing','mismatch']){
   mode=next;await safeClick(e,'刷新客户经营');await e.until(()=>!e.text().includes('226,716.98')&&e.text().includes('预计后续收入'));
   const blocked=Object.values(e.trees.get('business').nodes).find(n=>n.props['aria-label']?.includes('预估利润未核定'));
   assert.ok(blocked);assert.ok(!e.text().includes('226,716.98'));
  }
  assert.equal(e.hostCalls.length,0);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});


test('CO-VIS-009 四页统一二期范围，切页与刷新保留项目；收款单/工时单通过白名单Host穿透',async()=>{
 const b=summary(2,1400000);Object.assign(b,{receivedAmount:330000,outstandingAmount:1070000,invoicedAmount:40000,overdueAmount:510000});
 Object.assign(b.contracts[0],{projectId:'p1',projectName:'一期',contractAmount:600000,receivedAmount:90000,outstandingAmount:510000,invoicedAmount:40000,overdueAmount:510000});
 Object.assign(b.contracts[1],{projectId:'p2',projectName:'崇实交付二期',contractAmount:800000,receivedAmount:240000,outstandingAmount:560000,invoicedAmount:0,overdueAmount:0});
 const detail=()=>{const d=financialFixture(b);Object.assign(d.projects[1].currencies[0],{income:0,labor:56000,hours:80,reimburse:0,investment:56000});d.contractAmounts[1].netAmount=754716.98;
 d.receiptItems=[{id:'r2',projectId:'p2',contractId:'contract-2',currencyCode:'CNY',amount:240000,documentId:'receipt-2',code:'收款单二期',date:'2026-10-09',billTypeId:'receipt-bill'}];
 d.forward={asOfDate:'2026-10-13',sources:{plans:{status:'ready'},tasks:{status:'ready'},workTasks:{status:'ready'},laborActual:{status:'ready'}},receiptPlans:[{id:'plan2',contractId:'contract-2',projectId:'p2',date:'2026-10-09',amount:240000,received:240000,remaining:0}],events:[{id:'rp2',kind:'receipt',contractId:'contract-2',projectId:'p2',label:'二期方案款',plannedFinish:'2026-10-23',amount:240000}],labor:{projects:[{projectId:'p2',remainingHours:704,remainingCost:472000,rows:[{personId:'u2',personLabel:'工程师',actualHours:80,remainingHours:704,remainingCost:472000,rate:600,rateUnit:'hour',currencyCode:'CNY',taskId:'t2',taskLabel:'开发',projectLabel:'崇实交付二期'}]}]},executionTasks:Array.from({length:4},(_,i)=>({id:'task'+i,projectId:'p2',done:i===0})),actualLabor:[{id:'time2',projectId:'p2',personId:'u2',personLabel:'工程师',currencyCode:'CNY',hours:80,cost:56000,date:'2026-10-09',documentId:'timesheet-2',code:'工时单二期',billTypeId:'time-bill'}],receipts:null,forecast:{},notes:[]};return d;};
 const e=fixture(async(entry,args)=>entry.endsWith('create-qiqi-record-url')?{url:'https://app2.77hub.com/demo/app?objectId='+args[0].objectId}:b,undefined,undefined,async()=>detail());
 const selector=()=>Object.values(e.trees.get('business').nodes).find(n=>n.type==='FilterSelect'&&n.props.label==='收入投入观察范围');
 try{e.mount();await e.until(()=>selector());await e.guest.dispatch('business',selector().props.onValueChange.callbackId,['p2']);await e.until(()=>e.text().includes('226,716.98'));
 assert.ok(e.text().includes('240,000'));assert.ok(!e.text().includes('330,000'));assert.ok(!e.text().includes('510,000'));
 await safeClick(e,'项目与交付');await e.until(()=>e.text().includes('25%'));assert.ok(e.text().includes('10.2%'));
 const progress=Object.values(e.trees.get('business').nodes).filter(n=>n.props.role==='progressbar');assert.equal(progress.find(n=>n.props['aria-label']==='任务完成率').props['aria-valuenow'],25);assert.equal(progress.find(n=>n.props['aria-label']==='工时投入进度').props['aria-valuenow'],80/784*100);
 await safeClick(e,'合同与回款');await e.until(()=>e.button('合同2'));assert.ok(!e.button('合同1'));assert.match(e.text(),/第\s+1\s+期/);assert.ok(e.button('崇实交付二期'));
 await safeClick(e,'崇实交付二期');await e.until(()=>e.hostCalls.length===1&&!e.button('崇实交付二期').props.disabled);await e.until(()=>e.button('收款单二期'));await safeClick(e,'收款单二期');
 await safeClick(e,'成本与投入');await e.until(()=>e.button('工时单二期'));assert.ok(e.text().includes('472,000'));assert.ok(e.text().includes('56,000'));
 const costProgress=Object.values(e.trees.get('business').nodes).filter(n=>n.props.role==='progressbar');assert.equal(costProgress.find(n=>n.props['aria-label']==='人工金额投入进度').props['aria-valuenow'],56000/528000*100);assert.ok(!costProgress.some(n=>n.props['aria-label']==='开发 · 工程师工时投入'));
 await safeClick(e,'查看任务资源安排');await e.until(()=>Object.values(e.trees.get('business').nodes).some(n=>n.props['aria-label']==='开发 · 工程师工时投入'));assert.equal(selector().props.value,'p2');assert.equal(e.financialCalls.length,1);
 await safeClick(e,'成本与投入');await e.until(()=>e.button('工时单二期'));assert.equal(selector().props.value,'p2');
 await e.until(()=>!e.button('工时单二期').props.disabled);await safeClick(e,'工时单二期');await e.until(()=>e.hostCalls.length===3);
 await safeClick(e,'刷新客户经营');await e.until(()=>e.financialCalls.length===2&&e.button('工时单二期'));assert.equal(selector().props.value,'p2');
 assert.deepEqual(e.hostCalls.map(x=>x.input.url),['https://app2.77hub.com/demo/app?objectId=p2','https://app2.77hub.com/demo/app?objectId=receipt-2','https://app2.77hub.com/demo/app?objectId=timesheet-2']);
 const navigation=e.calls.filter(x=>x.entry.endsWith('create-qiqi-record-url'));assert.deepEqual(navigation.map(x=>x.args[0].objectType),['Project','Receipt','Timesheet']);assert.ok(e.calls.every(x=>!x.entry.includes('write-')&&!x.entry.includes('create-review')));assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});

// 明确 space 的历史 deep-link 保留旧闭环；无参数的新入口必须实际编译到总监工作台。
test('CO-DIR-003 正式Compiler默认入口为经营总览，既有业务插件不受影响', async () => {
 const e = fixture((entry, args) => entry.endsWith('read-director-records') ? { items: [], nextCursor: null, unrecognized: 0, nativeFields: {} } : invokeOperating(entry, args));
 try { e.guest.mount('business', 'customer-operations', { params: {} }); await e.until(() => e.text().includes('客户经营总览')); assert.ok(e.button('经营总览')); assert.equal(e.calls.some(c => c.entry.endsWith('read-operating-projects')), false); assert.deepEqual(e.errors, []); }
 finally { e.guest.unmount('business'); }
});

test('CBC-001 详情同次完整快照直接呈现四页，不再串行查询财务，捕获日保持',async()=>{
 const b=summary(1,800000);b.contracts[0].projectId='p1';
 const d=financialFixture(b);d.businessSnapshot=b;d.cacheInfo={hit:true,stored:true,capturedAt:'2026-10-14T00:00:00Z',expiresAt:'2026-10-21T00:00:00Z'};
 const e=fixture(async()=>({...b,financialSnapshot:d,cacheInfo:d.cacheInfo}));
 try {e.mount();await e.until(()=>e.text().includes('缓存快照'));
  assert.equal(e.calls.length,1);assert.equal(e.calls[0].args[0].includeFinancial,true);assert.equal(e.financialCalls.length,0);
  for(const tab of ['项目与交付','合同与回款','成本与投入','经营概况'])await safeClick(e,tab);
  assert.equal(e.calls.length,1);assert.equal(e.financialCalls.length,0);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('business');}
});


test('摘要Widget先命中完整快照后打开四页详情，无第二次服务函数或财务RPC',async()=>{
 const b=summary(1,800000);b.contracts[0].projectId='p1';const d=financialFixture(b);d.businessSnapshot=b;d.cacheInfo={hit:true,stored:true,capturedAt:'2026-10-14T00:00:00Z',expiresAt:'2026-10-21T00:00:00Z'};
 const e=fixture(async()=>({...b,financialSnapshot:d,cacheInfo:d.cacheInfo}));
 try{e.guest.mount('widget','qiqi-business-overview',{object:'accounts',recordId:'account-1'});await e.until(()=>e.text('widget').includes('80'));
 e.mount();await e.until(()=>e.text().includes('缓存快照'));for(const tab of ['项目与交付','合同与回款','成本与投入'])await safeClick(e,tab);
 assert.equal(e.calls.filter(c=>c.entry==='server/functions/read-customer-business').length,1);assert.equal(e.financialCalls.length,0);assert.deepEqual(e.errors,[]);
 }finally{e.guest.unmount('widget');e.guest.unmount('business');}
});

test('客户经营 Renderer 直接展示同次三主读数和一个准确客户链接，挂载零 RPC', async () => {
 const e=fixture(()=>{throw new Error('Renderer 不应读取服务端');});
 const result={status:'ready',level:'summary',customer:{recordId:'account-1',name:'当前客户'},
   contractAmount:1000,receivedAmount:400,outstandingAmount:600,overdueAmount:200,currencyCode:'CNY',
   costComplete:false,asOfDate:'2026-10-07',capturedAt:'2026-10-07T01:00:00Z',cacheHit:true};
 try {
  e.guest.mount('renderer','customer-business',{actionKey:'customer-business',result});
  await e.until(()=>e.text('renderer').includes('当前客户'));
  for (const amount of ['1,000', '400', '600']) assert.ok(e.text('renderer').includes(amount));
  assert.match(e.text('renderer'),/成本来源不完整/);
  const nodes=Object.values(e.trees.get('renderer').nodes);
  const links=nodes.filter(n=>n.type==='ZhikeLink');assert.equal(links.length,1);
  assert.deepEqual(links[0].props.destination,{kind:'record',object:'accounts',recordId:'account-1'});
  assert.equal(e.calls.length,0);assert.equal(e.financialCalls.length,0);assert.deepEqual(e.errors,[]);
 } finally {e.guest.unmount('renderer');}
});

test('客户经营 App 深链按客户 ID 回读原详情，不扫描组合、不生成管理安排或复盘', async () => {
 const b={...summary(),accountName:'指定客户'}, d=financialFixture(b);d.businessSnapshot=b;
 const e=fixture(async()=>({...b,financialSnapshot:d}));
 try {
  e.guest.mount('business','customer-operations',{params:{accountId:'account-1',section:'erp-business'}});
  await e.until(()=>e.text().includes('合同与回款'));
  assert.equal(e.calls.length,1);assert.equal(e.calls[0].entry,'server/functions/read-customer-business');
  assert.equal(e.calls[0].args[0].recordId,'account-1');assert.equal(e.financialCalls.length,0);
  assert.equal(e.calls.some(c=>/create|save|write|read-operating-map|read-director/.test(c.entry)),false);
  assert.deepEqual(e.errors,[]);
 } finally {e.guest.unmount('business');}
});
