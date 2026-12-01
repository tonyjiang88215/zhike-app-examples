import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { buildFixture } from './helpers/bundle.mjs';
import { sampleCatalog } from './helpers/catalog.mjs';
import { platformFixture, saveRequest, reviewedInput } from './helpers/platform.mjs';

globalThis.ZHIKE_API_TOKEN = 'fixture-token';
const historyKv = new Map();
globalThis.ZHIKE_APP_KV = { get: async key => historyKv.get(key) ?? null, set: async (key,value) => { historyKv.set(key,value); } };
const fixture = await buildFixture(); after(fixture.dispose);
const key = fixture.bundle.manifest.serverFunctions.find(item => item.key.endsWith('quote-storage')).key;
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; delete globalThis.ZHIKE_CURRENT_USER; delete globalThis.ZHIKE_CALLER_CAPABILITY; delete globalThis.ZHIKE_API_TOKEN; });
const invoke = async (action, payload) => { const result = await fixture.modules.server.dispatchServerInvocation({ kind: 'server_function', entryKey: key, args: [{ action, ...(payload === undefined ? {} : { payload }) }] }); if (result?.quoteError) throw new Error(result.quoteError); return result; };
function setup() {
  historyKv.clear();
  const platform = platformFixture(); globalThis.fetch = platform.fetch;
  globalThis.ZHIKE_CURRENT_USER = { workspaceMemberId: 'member_a', displayName: '销售 A' };
  globalThis.ZHIKE_CALLER_CAPABILITY = { requireWorkspaceAdmin: async () => { if (!platform.state.admin) throw new Error('admin_required'); } };
  return platform;
}

async function prepare() {
  await invoke('initialize');
  const company = await invoke('company');
  if (!company.company.name) await invoke('saveCompany', { company: { schemaVersion: 1, name: '测试服务企业', address: '', phone: '', email: '' }, expectedRevision: company.revision });
  const current = await invoke('catalog');
  if (!current.catalog.confirmed) await invoke('saveCatalog', { catalog: { ...sampleCatalog(), confirmed: true }, expectedRevision: current.revision });
}

test('对话分区随快照保存、重试与来源版本继承，客户端不能替换来源分区', async () => {
  const { state } = setup(); await prepare();
  const conversationScenario = `quote:${crypto.randomUUID()}`, request = saveRequest({ conversationScenario });
  const first = await invoke('save', request);
  assert.equal(first.snapshot.conversationScenario, conversationScenario);
  assert.deepEqual(await invoke('load', first.version.recordId), first);
  assert.deepEqual(await invoke('save', request), first);
  await assert.rejects(() => invoke('save', { ...request, conversationScenario: `quote:${crypto.randomUUID()}` }), /内容已改变/);
  const second = await invoke('save', saveRequest({ sourceId: first.version.recordId }));
  assert.equal(second.snapshot.conversationScenario, conversationScenario);
  await assert.rejects(() => invoke('save', saveRequest({ sourceId: first.version.recordId, conversationScenario: `quote:${crypto.randomUUID()}` })), /分区.*来源/);
  assert.equal(state.records.length, 2); assert.equal(state.files.length, 2);
});

test('对话分区兼容旧快照和旧重试；新界面沿旧recordId延续且不重写历史', async () => {
  const { state } = setup(); await prepare();
  const request = saveRequest(), first = await invoke('save', request), original = state.files[0].content;
  assert.equal(first.snapshot.conversationScenario, undefined);
  assert.deepEqual(await invoke('save', request), first);
  const next = await invoke('save', saveRequest({ sourceId: first.version.recordId, conversationScenario: `quote:${first.version.recordId}` }));
  assert.equal(next.snapshot.conversationScenario, `quote:${first.version.recordId}`);
  assert.equal(state.files[0].content, original);
  assert.deepEqual(await invoke('load', first.version.recordId), first);
});

test('对话分区拒绝非法字段与超限标识，准备失败不创建记录或附件', async () => {
  const { state } = setup(); await prepare();
  for (const conversationScenario of ['assistant', 'quote:', 'quote:../other', `quote:${'a'.repeat(59)}`, { id: 'quote:a' }]) {
    await assert.rejects(() => invoke('save', saveRequest({ conversationScenario })), /对话分区/);
  }
  assert.equal(state.records.length, 0); assert.equal(state.files.length, 0);
});

test('Runner 只接受 manual/follow 时，初始化、保存和附件读回仍完成', async () => {
  const platform = setup();
  globalThis.fetch = (url, options = {}) => {
    if (options.redirect === 'error') throw new TypeError('Invalid redirect value');
    return platform.fetch(url, options);
  };
  await prepare();
  const saved = await invoke('save', saveRequest());
  assert.equal(saved.version.state, 'ready');
  assert.deepEqual(await invoke('load', saved.version.recordId), saved);
  assert.equal(platform.state.records.length, 1);
  assert.equal(platform.state.files.length, 1);
});

test('平台意外重定向及签名地址二次重定向均拒绝，不产生保存成功', async () => {
  const platform = setup(); await prepare();
  const saved = await invoke('save', saveRequest());
  let redirectPlatform = true;
  globalThis.fetch = async (url, options = {}) => {
    if ((redirectPlatform && String(url).endsWith('/query')) || String(url).startsWith('https://storage.invalid/')) {
      assert.equal(options.redirect, 'manual');
      return new Response(null, { status: 302, headers: { location: 'https://unexpected.invalid/' } });
    }
    return platform.fetch(url, options);
  };
  await assert.rejects(() => invoke('list'), /平台请求未完成/);
  redirectPlatform = false;
  await assert.rejects(() => invoke('load', saved.version.recordId), /快照附件下载失败/);
  assert.equal(platform.state.records.length, 1);
  assert.equal(platform.state.files.length, 1);
});

test('实际 SDK Server artifact 保存、重试、重开和不可覆盖派生版本', async () => {
  const { state } = setup(); await prepare();
  const request = saveRequest(); const first = await invoke('save', request);
  assert.equal(first.snapshot.totals.total, '22600'); assert.equal(first.version.opportunityName, '智能产线采购');
  assert.equal(state.records.length, 1); assert.equal(state.files.length, 1);
  assert.equal(state.records[0].values.quote_state, 'ready');
  assert.equal(Object.values(state.records[0].values).some(value => typeof value === 'string' && value.includes('内部底价')), false);
  assert.equal(JSON.parse(state.files[0].content).input.internalNote, '内部底价');
  assert.deepEqual(await invoke('load', first.version.recordId), first);
  assert.deepEqual(await invoke('save', request), first); assert.equal(state.records.length, 1);
  await assert.rejects(() => invoke('save', { ...request, input: reviewedInput({ ...request.input, tax: '0' }) }), /内容已改变/);
  const derived = await invoke('save', saveRequest({ sourceId: first.version.recordId, input: { ...request.input, tax: '0' } }));
  assert.equal(derived.snapshot.totals.total, '20000'); assert.equal(state.records.length, 2);
  assert.equal((await invoke('load', first.version.recordId)).snapshot.totals.total, '22600');
});

test('上传失败、登记失败、创建失败均保留可重试状态且不产生重复版本/附件', async () => {
  for (const failure of ['failUpload', 'failComplete', 'failCreate']) {
    const { state } = setup(); await prepare(); state[failure] = 1;
    const request = saveRequest(); await assert.rejects(() => invoke('save', request), /平台请求未完成/);
    if (state.records.length) {
      assert.equal(state.records[0].values.quote_state, 'pending');
      await assert.rejects(() => invoke('load', state.records[0].recordId), /未完成/);
    }
    const success = await invoke('save', request);
    assert.equal(success.version.state, 'ready'); assert.equal(state.records.length, 1); assert.equal(state.files.length, 1);
  }
});

test('App 成员检查覆盖分页、直接读取、复制来源与前端身份伪造', async () => {
  const { state } = setup(); await prepare(); const a = await invoke('save', saveRequest());
  globalThis.ZHIKE_CURRENT_USER.workspaceMemberId = 'member_b';
  assert.deepEqual((await invoke('list')).items, []);
  let index = state.calls.length;
  await assert.rejects(() => invoke('load', a.version.recordId), /不属于当前成员/);
  assert.equal(state.calls.slice(index).some(call => call.path.includes('/files')), false);
  await assert.rejects(() => invoke('save', saveRequest({ sourceId: a.version.recordId })), /不属于当前成员/);
  await assert.rejects(() => invoke('save', saveRequest({ quote_member_id: 'member_a' })), /不支持/);
  await assert.rejects(() => invoke('save', saveRequest({ input: { ...saveRequest().input, total: '1' } })), /不支持/);
  delete globalThis.ZHIKE_CURRENT_USER;
  index = state.calls.length;
  await assert.rejects(() => invoke('list'), /current_user_unavailable/); assert.equal(state.calls.length, index);
});

test('精确 binding 恢复；管理员、schema 与附件完整性拒绝路径', async () => {
  const { state } = setup(); state.admin = false;
  await assert.rejects(() => invoke('initialize'), /admin_required/); assert.equal(state.setting.value, null);
  state.admin = true; await prepare(); const slug = state.setting.value.objectSlug;
  await prepare(); assert.equal(state.setting.value.objectSlug, slug);
  assert.equal(state.calls.filter(call => call.path === '/objects' && call.method === 'POST').length, 1);
  const quote = await invoke('save', saveRequest());
  state.wrongHash = true; await assert.rejects(() => invoke('load', quote.version.recordId), /不匹配|JSON|报价/); state.wrongHash = false;
  state.records[0].values.quote_total_cents = '1'; await assert.rejects(() => invoke('load', quote.version.recordId), /校验失败/);
  state.schema.fields.find(field => field.fieldSlug === 'quote_member_id').valueType = 'number';
  await assert.rejects(() => invoke('list'), /不兼容/);
});


test('成员筛选在分页前完成；下一页不混入其他成员摘要或正文', async () => {
  const { state } = setup(); await prepare();
  const first = await invoke('save', saveRequest());
  for (let i = 2; i <= 14; i++) state.records.push({ ...structuredClone(state.records[0]), recordId: `quote_${i}`, values: { ...state.records[0].values, quote_operation_key: crypto.randomUUID(), quote_member_id: i === 14 ? 'member_b' : 'member_a' } });
  const page = await invoke('list'); assert.equal(page.items.length, 12); assert.equal(page.nextCursor, '12');
  const next = await invoke('list', page.nextCursor); assert.equal(next.items.length, 1); assert.equal(next.nextCursor, null);
  assert.equal([...page.items, ...next.items].some(item => item.recordId === 'quote_14'), false);
  assert.equal('snapshot' in page.items[0], false);
  state.records[0].values.quote_file_id = 'file_elsewhere';
  await assert.rejects(() => invoke('load', first.version.recordId), /平台请求未完成/);
});

test('正式保存需关联商机；商机名称伪造与附件内容被替换不能成功', async () => {
  const { state } = setup(); await prepare();
  await assert.rejects(() => invoke('save', saveRequest({ opportunityName: '伪造商机' })), /名称已变化/);
  assert.equal(state.records.length, 0);
  await assert.rejects(() => invoke('save', saveRequest({ opportunityId: '', opportunityName: '' })), /关联商机/);
  assert.equal(state.records.length, 0);
  const saved = await invoke('save', saveRequest());
  state.files[0].content = state.files[0].content.replace('内部底价', '改动底价');
  await assert.rejects(() => invoke('load', saved.version.recordId), /校验失败/);
});


test('商机客户全称来自关联客户；读取失败或缺失关联不冒充客户抬头', async () => {
  const { state } = setup(); await prepare();
  const context = await invoke('documentContext', 'opp_1');
  assert.equal(context.customer.accountId, 'account_1');
  assert.equal(context.customer.name, '启明制造股份有限公司');
  assert.deepEqual(context.customer.websites, ['https://example.invalid/']);
  assert.equal(context.preparedBy.name, '销售 A');
  state.accountReadable = false;
  await assert.rejects(() => invoke('documentContext', 'opp_1'), /客户.*读取|客户.*不可用/);
  state.accountReadable = true;
  delete state.opportunity.values.account_id;
  await assert.rejects(() => invoke('documentContext', 'opp_1'), /关联.*字段|客户.*读取/);
  state.opportunity.values.account_id = null;
  assert.equal((await invoke('documentContext', 'opp_1')).customer, null);
});

test('双方抬头与出具人冻结，旧版本不读取当前 CRM；同一操作重试不漂移', async () => {
  const { state } = setup(); await prepare();
  const company = await invoke('company');
  await invoke('saveCompany', { company: { schemaVersion: 1, name: '示例报价方有限公司', address: '示例办公地址', phone: '400-000-0000', email: 'sales@example.invalid' }, expectedRevision: company.revision });
  const context = await invoke('documentContext', 'opp_1');
  const request = saveRequest({ documentContext: context });
  const saved = await invoke('save', request);
  assert.equal(saved.snapshot.document.context.customer.name, state.account.values.name);
  assert.equal(saved.snapshot.document.context.company.name, '示例报价方有限公司');
  assert.ok(saved.snapshot.document.number.includes(request.operationKey.toUpperCase()));
  state.account.values.name = '更新后的客户全称';
  state.accountReadable = false;
  assert.deepEqual(await invoke('load', saved.version.recordId), saved);
  assert.deepEqual(await invoke('save', request), saved);
  const count = state.records.length;
  await assert.rejects(() => invoke('save', { ...request, operationKey: crypto.randomUUID() }), /客户.*读取|客户.*不可用/);
  assert.equal(state.records.length, count);
  state.accountReadable = true;
  await assert.rejects(() => invoke('save', { ...request, operationKey: crypto.randomUUID() }), /抬头.*变化/);
  const fresh = await invoke('save', saveRequest({ documentContext: await invoke('documentContext', 'opp_1') }));
  assert.equal(fresh.snapshot.document.context.customer.name, '更新后的客户全称');
});

test('客户端不能伪造客户与出具人；公司配置由管理员 CAS 保护', async () => {
  const { state } = setup(); await prepare();
  const context = await invoke('documentContext', 'opp_1');
  await assert.rejects(() => invoke('save', saveRequest({ documentContext: { ...context, customer: { ...context.customer, name: '伪造抬头' } } })), /抬头.*变化/);
  await assert.rejects(() => invoke('save', saveRequest({ documentContext: { ...context, preparedBy: { name: '董事长', email: '' } } })), /抬头.*变化/);
  assert.equal(state.records.length, 0);
  const company = { schemaVersion: 1, name: '示例公司', address: '', phone: '', email: '' };
  state.admin = false;
  await assert.rejects(() => invoke('saveCompany', { company, expectedRevision: 0 }), /admin_required/);
  state.admin = true;
  await invoke('saveCompany', { company, expectedRevision: 1 });
  await assert.rejects(() => invoke('saveCompany', { company: { ...company, name: '过期编辑' }, expectedRevision: 1 }), /其他管理员|revision_conflict|平台请求未完成/);
  assert.equal((await invoke('company')).company.name, '示例公司');
});

test('服务端也拒绝未复核、空报价方及未关联客户，失败零业务写入', async () => {
  const { state } = setup(); await prepare();
  const request = saveRequest(); delete request.input.commercialReview;
  await assert.rejects(() => invoke('save', request), /复核/);
  state.companySetting.value.name = '';
  await assert.rejects(() => invoke('save', saveRequest()), /报价方/);
  state.companySetting.value.name = '测试企业'; state.opportunity.values.account_id = null;
  await assert.rejects(() => invoke('save', saveRequest()), /关联客户/);
  assert.equal(state.records.length, 0); assert.equal(state.files.length, 0);
});


test('pending 上传失败后 CRM 变更仍按原抬头重试，公开模型排除客户身份与配置修订', async () => {
  const { state } = setup(); await prepare();
  const context = await invoke('documentContext', 'opp_1');
  const request = saveRequest({ documentContext: context });
  state.failUpload = 1;
  await assert.rejects(() => invoke('save', request));
  state.account.values.name = '变更后的客户'; state.accountReadable = false;
  const saved = await invoke('save', request);
  assert.equal(saved.snapshot.document.context.customer.name, '启明制造股份有限公司');
  assert.equal(state.records.length, 1); assert.equal(state.files.length, 1);
  const { publicDocument } = await import('./helpers/domain.mjs').then(module => module.loadDomain());
  const serialized = JSON.stringify(publicDocument(saved.snapshot));
  assert.equal(serialized.includes('account_1'), false);
  assert.equal(serialized.includes('companyRevision'), false);
  assert.equal(serialized.includes('内部底价'), false);
});

test('商机报价单在分页前求交成员与商机，拒绝伪造商机身份', async () => {
  const { state } = setup(); await prepare();
  const saved = await invoke('save', saveRequest());
  state.records.push({ ...structuredClone(state.records[0]), recordId: 'quote_other_opp', values: { ...state.records[0].values, quote_opportunity_id: 'opp_other' } });
  state.records.push({ ...structuredClone(state.records[0]), recordId: 'quote_other_member', values: { ...state.records[0].values, quote_member_id: 'member_other' } });
  assert.equal((await invoke('opportunity', 'opp_1')).displayLabel, '智能产线采购');
  const page = await invoke('listOpportunity', { opportunityId: 'opp_1' });
  assert.deepEqual(page.items.map(item => item.recordId), [saved.version.recordId]);
  assert.equal(page.nextCursor, null);
  const query = state.calls.findLast(call => call.path.endsWith('/query'));
  assert.ok(query.body.filter.$and.some(condition => condition.field === 'quote_opportunity_id' && condition.value === 'opp_1'));
  await assert.rejects(() => invoke('listOpportunity', { opportunityId: 'opp_other' }));
});

test('真实保存快照→比较→待确认→登记→重复/旧卡拒绝→撤销形成完整闭环，不更改历史附件', async () => {
 const platform = setup(); await prepare();
 const scenario='quote:history-flow';
 const first=await invoke('save',saveRequest({conversationScenario:scenario}));
 const next=reviewedInput({...first.snapshot.input,payments:[{name:'启动',percent:'10'},{name:'验收',percent:'90'}]});
 const second=await invoke('save',saveRequest({input:next,sourceId:first.version.recordId,conversationScenario:scenario}));
 await invoke('draftPut',{input:next,sourceId:second.version.recordId,opportunityId:'opp_1',conversationScenario:scenario});
 const readTool=fixture.bundle.manifest.agents.find(item=>item.key==='quote-assistant').tools.find(item=>item.key==='read-quote');
 const actual=await fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:readTool.entry,input:{scenario}});
 const background=actual.context.join('');assert.ok(background.includes(platform.state.account.values.name));assert.ok(background.includes(platform.state.opportunity.displayLabel));
 const history=request=>invoke('historyRead',{scenario,request});
 const original=platform.state.files.map(file=>file.content);
 const report=await history({operation:'compare',baselineId:first.version.recordId});
 assert.equal(report.deltaCents,'0');assert.equal(report.changes[0].path,'payments');
 assert.equal(platform.state.historySettings.size,0);
 const details={recordId:first.version.recordId,recipient:'张经理',channel:'微信',occurredOn:'2026-10-19',period:'afternoon'};
 const old=await history({operation:'prepareSent',details});
 const proposal=await history({operation:'prepareSent',details:{...details,recipient:'李经理'}});
 assert.equal(platform.state.historySettings.size,0);
 await assert.rejects(()=>invoke('sentConfirm',{scenario,request:{id:old.id,details:old.details}}),/更正或取消/);
 const payload={scenario,request:{id:proposal.id,details:proposal.details}};
 const record=await invoke('sentConfirm',payload);assert.equal(record.source,'user_confirmed');
 assert.deepEqual(await invoke('sentConfirm',payload),record);
 assert.equal((await history({operation:'sent'})).records.length,1);
 assert.equal((await history({operation:'sent'})).latest.items[0].recordId,first.version.recordId);
 await invoke('sentRevoke',{scenario,request:{recordId:first.version.recordId,id:record.id}});
 const sent=await history({operation:'sent'});assert.equal(sent.latest.kind,'missing');assert.equal(sent.records[0].status,'void');
 assert.deepEqual(platform.state.files.map(file=>file.content),original);assert.equal(platform.state.records.length,2);
 globalThis.ZHIKE_CURRENT_USER={workspaceMemberId:'member_b',displayName:'其他成员'};
 await assert.rejects(()=>history({operation:'load',recordId:first.version.recordId}),/切换|当前|成员/);
 await invoke('preparationBegin',{scenario:'quote:other-member',opportunityId:''});
 await assert.rejects(()=>invoke('historyRead',{scenario:'quote:other-member',request:{operation:'load',recordId:first.version.recordId}}),/不属于当前成员/);
});
