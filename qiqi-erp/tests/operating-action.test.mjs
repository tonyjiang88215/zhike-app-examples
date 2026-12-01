import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { operatingReportInput, operatingReportParams } from '../src/shared/action-navigation.ts';

const ports = ['operating-economics-cache','business-view','erp-source','workbench','truth','commercial','zhike-open-api','customer-business-cache'];
const bundle = await build({ entryPoints: ['src/app/actions/operating-analysis.tools.ts'], bundle: true, write: false, format: 'cjs', platform: 'neutral', plugins: [{ name: 'current-member-sources', setup(p) {
  p.onResolve({ filter: /\.js$|^@77-zhike\/app-sdk\/server$/ }, a => {
    const name = a.path.split('/').at(-1).replace(/\.js$/, '');
    if (ports.includes(name) || a.path === '@77-zhike/app-sdk/server') return { path: name, external: true };
  });
} }] });
function fixture() {
  const calls = [], customers=[{recordId:'a1',objectSlug:'accounts',displayLabel:'甲',values:{}}]; let linkRevision = 1, changeDuringRead = false;
  const p = (id, customerId, grossProfit) => ({ id, code: id, name: id, customerId, accountId: 'a1', accountName: '甲', income: 200, cost: null, grossProfit, received: 0, progressRate: 0 });
  const items = [p('p1','c1',100), p('p2','c2',1000000)];
  const sdk = { defineTool: v => v, getCurrentUser: () => ({ workspaceMemberId: 'member' }), ZHIKE_CURRENT_USER_TOKEN: 'current-member-token' };
  const deps = {
    server: sdk,
    'business-view': { readCustomerBusinessCacheScope: async id => { assert.equal(id, 'a1'); calls.push('link'); return { customerId: 'c1', identity: [linkRevision], verify: async () => calls.push('verify') }; } },
    'operating-economics-cache': { readOperatingEconomics: async () => { calls.push('read-authorized-cache'); if(changeDuringRead)linkRevision++; return { status: 'ready', epoch: 'epoch', currencyCode: 'CNY', capturedAt: '2026-10-21T00:00:00Z', expiresAt: '2026-10-28T00:00:00Z', completed: items.length, total: items.length, items }; } },
    'erp-source': { readOperatingMap: async () => { throw Error('禁止使用共享合同毒数据：1000000000'); } },
    'customer-business-cache': { cachedCustomer: async(_kind,input,_load) => { assert.equal(input.recordId,'a1'); calls.push('personal-funds'); return {recordId:'a1',erpCustomerId:'c1',dataVisibility:'visible',currencyCode:'CNY',contractAmount:100,receivedAmount:50,outstandingAmount:50,overdueAmount:10,projectCount:1,cacheInfo:{hit:true,capturedAt:'2026-10-21T00:00:00Z'}}; } },
    workbench: { readOperatingSummary: async () => ({ items: [] }) }, truth: {}, commercial: {}, 'zhike-open-api': {getRecord:async(_object,id)=>customers.find(c=>c.recordId===id),listRecords:async()=>({items:customers,nextCursor:null})},
  };
  const m = { exports: {} };
  new Function('require','module','exports',bundle.outputFiles[0].text)(name => { assert.ok(deps[name],name); return deps[name]; },m,m.exports);
  return { tool: m.exports.default, items, calls, sdk, customers,changeLinkDuringRead:()=>{changeDuringRead=true;} };
}
test('客户报表聚合前按真实 Link customerId 求交，拒绝仅 CRM 映射同名/误挂项目', async () => {
  const f = fixture();
  const result = await f.tool.execute({ subject: { object:'accounts',recordId:'a1' }, view:'profit' });
  assert.equal(result.projectCount,1); assert.deepEqual(result.rows.map(r => r.id),['p1']);
  assert.equal(result.metrics.find(m => m.key === 'grossProfit').value,100);
  assert.equal(result.metrics.find(m => m.key === 'cost').value,undefined);
  assert.equal(result.metrics.find(m => m.key === 'cost').missingCount,1);
  assert.deepEqual(f.calls,['link','verify','read-authorized-cache','link','verify']);
  f.changeLinkDuringRead();
  await assert.rejects(f.tool.execute({subject:{object:'accounts',recordId:'a1'},view:'profit'}),/customer_scope_changed/);
});
test('显式项目范围、原快照失效及成员上下文门禁；不启动刷新或写业务', async () => {
  const f = fixture(); const result = await f.tool.execute({ projectId:'p1',view:'profit' });
  assert.deepEqual(result.rows.map(r => r.id),['p1']);
  f.items.pop();
  await assert.rejects(f.tool.execute({ view:'profit',snapshot:result.snapshot }), /snapshot_changed/);
  await assert.rejects(f.tool.execute({ subject:{object:'accounts',recordId:'a1'},projectId:'p1' }), /scope_invalid/);
  f.sdk.ZHIKE_CURRENT_USER_TOKEN = '';
  await assert.rejects(f.tool.execute({ view:'profit' }), /current_user_required/);
  assert.ok(f.calls.every(c => !/refresh|write/.test(c)));
});
test('合法报表链接保留完整客户/维度/筛选/快照；页面参数不授予范围或开放任意查询', async () => {
  const f = fixture(); const result = await f.tool.execute({ subject:{object:'accounts',recordId:'a1'},view:'profit',groupBy:'project',onlyLoss:false });
  const params = operatingReportParams(result), input = operatingReportInput(params);
  assert.equal(params.accountId,'a1'); assert.equal(params.snapshot,result.snapshot); assert.equal(params.view,'profit');
  assert.deepEqual(input.subject,{object:'accounts',recordId:'a1'}); assert.equal(input.onlyLoss,false);
  const reopened = await f.tool.execute(input); assert.equal(reopened.snapshot,result.snapshot);
  assert.throws(() => operatingReportInput({view:'profit',sql:'select *'}), /invalid/);
  assert.throws(() => operatingReportInput({view:'profit',onlyLoss:'anything'}), /invalid/);
  assert.throws(() => operatingReportInput({view:'profit',accountId:''}), /scope_invalid/);
  assert.throws(() => operatingReportInput({}), /input_invalid/);
});
test('共享合同毒数据不进入 Action；只用个人缓存，预算外客户金额未知不冒充全局排名',async()=>{
  const f=fixture();const single=await f.tool.execute({view:'receivables'});
  assert.equal(single.metrics.find(m=>m.key==='contract-outstanding').value,50);
  assert.equal(single.metrics.find(m=>m.key==='contract-overdueReceivables').value,10);
  assert.ok(f.calls.includes('personal-funds'));assert.ok(single.sources.every(s=>!s.text.includes('1000000000')));
  f.customers.push({recordId:'a2',objectSlug:'accounts',displayLabel:'乙',values:{}},{recordId:'a3',objectSlug:'accounts',displayLabel:'丙',values:{}});
  const partial=await f.tool.execute({view:'receivables'}), amount=partial.metrics.find(m=>m.key==='contract-outstanding');
  assert.equal(amount.value,undefined);assert.equal(amount.knownSubtotal,50);assert.equal(amount.missingCount,2);
  assert.ok(partial.notes.some(n=>n.includes('不能据此给出全局合同资金总额或完整排名')));
  assert.ok(partial.signals.every(s=>s.label.startsWith('已读客户范围')));
  assert.notEqual(partial.snapshot,single.snapshot);
});
