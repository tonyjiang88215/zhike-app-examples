import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { buildAppBundle } from '../../../developer-tools/packages/app-sdk/src/toolchain/real-build.js';
import { createGuestRuntime } from '../../../integration-app-runtime/src/client-ui/guest.js';
import { applyTreePatch, emptyTree } from '../../../integration-app-runtime/src/client-ui/index.js';
import { fixture as projectFixture } from './helpers/project-workbench-fixture.mjs';
import { gqlListResult, parseGraphqlListQuery, v1Ok } from './helpers/graphql-mock.mjs';
import { ZHIKE_API_ORIGIN, ZHIKE_OPEN_API_BASE } from '../src/server/platform-endpoints.ts';
import { ERP_ENVIRONMENT_KEY } from '../src/server/erp/environment.ts';
import { analyzeEconomics } from '../src/shared/operating-analysis.ts';
import { operatingReportParams } from '../src/shared/action-navigation.ts';

// 正式 Compiler 产物与正式 Guest；仅将出站 HTTP、当前调用身份及 KV 替换为受控端口。
const bundle = await buildAppBundle({ projectDirectory: process.cwd() });
const bytes = kind => bundle.artifacts.find(a => a.kind === kind).bytes;
const server = await build({ stdin: { contents: new TextDecoder().decode(bytes('server')), resolveDir: process.cwd() }, bundle: true, write: false, format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/runtime-sdk.mjs')} });
const directory=await mkdtemp(resolve(tmpdir(),'erp-actions-runtime-'));
await writeFile(resolve(directory,'client.mjs'),bytes('client'));
await writeFile(resolve(directory,'server.mjs'),server.outputFiles[0].text);
const {createClientApp}=await import(pathToFileURL(resolve(directory,'client.mjs')).href);
const {dispatchServerInvocation}=await import(pathToFileURL(resolve(directory,'server.mjs')).href);
await rm(directory,{recursive:true,force:true});
const previousFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = previousFetch; });
const basePath = new URL(ZHIKE_OPEN_API_BASE).pathname;
function source() {
  const f = projectFixture(), requests = [], storage = new Map(), settings=new Map(); let denied = false, projectDenied = false;
  globalThis.qiqiRuntimeTest = { getSetting:async key=>settings.get(key)??{value:null,revision:0},get:async key=>storage.get(key)??null,set:async(key,value)=>storage.set(key,value),delete:async key=>storage.delete(key) };
  const envelope = value => v1Ok(value?.data ? gqlListResult(value.data.list ?? [], value.data.page?.count ?? value.data.list?.length ?? 0) : value);
  globalThis.fetch = async (url, init={}) => {
    const u = new URL(String(url)); requests.push({ path:u.pathname,method:init.method??'GET' });
    if (u.pathname === '/idps/userinfo') return Response.json({tenant_id:'tenant-1',tenant_name:'测试租户',user_id:'user-1'});
    if (u.origin === ZHIKE_API_ORIGIN) {
      if (u.pathname === `${basePath}/link-sets`) {
        const personal = u.searchParams.get('key') === 'qiqi-personnel';
        return Response.json({ items:[{id:personal?'personnel-set':'customer-set',name:personal?'企企人员映射':'企企客户映射',key:personal?'qiqi-personnel':'qiqi-customers',localType:personal?{kind:'member'}:{kind:'record',objectSlug:'accounts'},externalSystemKey:'qiqi-erp',environmentKey:ERP_ENVIRONMENT_KEY,externalTenantId:'tenant-1',externalType:personal?'User':'Customer',ownerKind:'app',ownerRefId:'app',ownerClientId:'client',status:'active',revision:1}],nextCursor:null });
      }
      if (u.pathname.endsWith('/personnel-set/lookup')) return Response.json({id:'person-link',setId:'personnel-set',localId:'member-1',externalId:'user-1',revision:1});
      if (u.pathname.endsWith('/customer-set/lookup')) return Response.json({id:'customer-link',setId:'customer-set',localId:'a1',externalId:'c1',revision:1});
      if (u.pathname.endsWith('/customer-set/links')) return Response.json({items:[{id:'customer-link',setId:'customer-set',localId:'a1',externalId:'c1',revision:1}],nextCursor:null});
      if (u.pathname === `${basePath}/objects/accounts/records`) return Response.json({items:[{objectSlug:'accounts',recordId:'a1',displayLabel:'客户甲',values:{}}],nextCursor:null});
      if (u.pathname.endsWith('/objects/accounts/records/a1')) {
        assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-current-user-token');
        return denied ? Response.json({code:'record_not_found'},{status:404}) : Response.json({objectSlug:'accounts',recordId:'a1',displayLabel:'客户甲',values:{}});
      }
    }
    if (u.pathname === '/erx/api/v1/graphql') {
      const query = parseGraphqlListQuery(JSON.parse(init.body));
      if (query.objectType === 'User') return envelope({data:{page:{count:1},list:[{id:'user-1',name:'企企人员',isLoginUser:true,disabledTime:null}]}});
      if (query.objectType === 'Customer') return envelope({data:{page:{count:1},list:[{id:'c1',name:'客户甲'}]}});
      if (query.objectType === 'Project' && projectDenied) return envelope({data:{page:{count:0},list:[]}});
      return envelope(await f.port.request('/erx/api/v1/graphql', query));
    }
    throw Error(`unexpected_http:${u.pathname}`);
  };
  return { ...f, requests, revoke:()=>{denied=true;}, hideProject:()=>{projectDenied=true;}, async seedReport() {
    const hash=async value=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))).toString('hex');
    const context=await hash(['connection-1','generation-1','tenant-1']),key=`operating-economics-shared-job:${(await hash(['connection-1','tenant-1'])).slice(0,32)}`;
    settings.set('operating-project-economics-v1',{value:{version:1,epoch:'e',reportDefinitionId:'report1',currencyCode:'CNY'},revision:1});
    settings.set(key,{value:{version:1,context,epoch:'e',run:'run',ids:['p1'],cursor:1,status:'complete',capturedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),lease:null},revision:1});
    storage.set(`operating-economics:${context}:e:run:0`,JSON.stringify([{id:'p1',code:'P1',name:'项目甲',customerId:'c1',income:100,cost:null,grossProfit:40,received:0,progressRate:0}]));
  } };
}
const invoke = (key,input) => dispatchServerInvocation({kind:'app_action',entryKey:`action/${key}`,input});
function guest(invokeServerFunction) {
  const trees = new Map(), errors=[], calls=[];
  const runtime = createGuestRuntime(createClientApp,message=>{
    if(message.type==='ui_patch')trees.set(message.viewId,applyTreePatch(trees.get(message.viewId)??emptyTree(),message.patch));
    if(message.type==='extension_error')errors.push(message);
  },{currentUser:{workspaceMemberId:'member-1',displayName:'成员',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:async(entry,args)=>{calls.push({entry,args});return invokeServerFunction(entry,args);}});
  const nodes = id => Object.values(trees.get(id)?.nodes??{});
  const text = id => nodes(id).filter(n=>n.type==='TextValue').map(n=>n.props.text).join('');
  return {runtime,trees,errors,calls,nodes,text,async until(fn){const end=Date.now()+3000;while(!fn()&&Date.now()<end)await setTimeout(5);assert.ok(fn(),'Guest未形成预期业务结果');}};
}
test('客户经营摘要打开同一智客客户详情，不跳转ERP工作台或额外查询',async()=>{
  assert.equal(bundle.manifest.actions.find(action=>action.key==='customer-business').toolRenderer.dedupeBy,'customer.recordId');
  const e=guest(async()=>{throw new Error('摘要导航不应请求服务端');});
  try {
    e.runtime.mount('customer-summary','customer-business',{result:{status:'ready',customer:{recordId:'account-42',name:'客户甲'},currencyCode:'CNY',contractAmount:6200000,receivedAmount:210000,outstandingAmount:5990000,overdueAmount:5990000,cacheHit:true,capturedAt:'2026-10-18T09:15:10Z'},actionKey:'customer-business'});
    await e.until(()=>e.nodes('customer-summary').some(n=>n.type==='ZhikeLink'));
    const links=e.nodes('customer-summary').filter(n=>n.type==='ZhikeLink');
    assert.equal(links.length,1);
    assert.deepEqual(links[0].props.destination,{kind:'record',object:'accounts',recordId:'account-42'});
    assert.deepEqual(e.calls,[]);
    assert.deepEqual(e.errors,[]);
  } finally {e.runtime.unmount('customer-summary');}
});
test('正式 Action dispatch → 真实个人身份/Link/受控 HTTP → 计算结果，不激活页面或 Agent',async()=>{
  const f=source();
  const result=await invoke('project-analysis',{query:'项目甲',view:'effort',subject:{object:'accounts',recordId:'a1'}});
  assert.deepEqual(result.analysis.metrics.map(m=>m.value),[24,28,4]);
  assert.ok(new TextEncoder().encode(JSON.stringify(result)).length<64*1024);
  const evidence=await invoke('project-evidence',{projectId:'p1'});
  assert.equal(evidence.evidence.audience,'internal');assert.ok(evidence.evidence.sources.length>0);
  const emptyReport=await invoke('operating-analysis',{view:'profit'});assert.equal(emptyReport.status,'not-configured');
  await f.seedReport();const report=await invoke('operating-analysis',{view:'profit'});
  assert.equal(report.status,'ready');assert.equal(report.projectCount,1);assert.equal(report.metrics.find(m=>m.key==='grossProfit').value,40);assert.equal(report.metrics.find(m=>m.key==='cost').missingCount,1);
  const receivables=await invoke('operating-analysis',{view:'receivables'});
  assert.ok(receivables.notes.some(n=>n.includes('1位金额未提供')));assert.ok(receivables.metrics.every(m=>m.value===undefined));
  assert.ok(!f.requests.some(r=>r.path.includes('external-sources')||r.path.includes('query-records')));
  assert.ok(f.requests.every(r=>r.method==='GET'||['/erx/api/v1/graphql','/idps/userinfo'].includes(r.path)));
  f.revoke();await assert.rejects(invoke('project-analysis',{projectId:'p1',subject:{object:'accounts',recordId:'a1'}}),/record_not_found/);
});
test('正式 Guest 摘要3读数/2重点/1准确链接；项目只读挂载不启动共享刷新',async()=>{
  const f=source();const result=await invoke('project-analysis',{projectId:'p1',view:'effort'});
  const e=guest(async(entry,args)=>{
    if(entry==='server/functions/read-operating-economics')return{status:'empty',epoch:null,currencyCode:'CNY',capturedAt:null,expiresAt:null,completed:0,total:0,items:[]};
    return dispatchServerInvocation({kind:'server_function',entryKey:entry,args});
  });
  try {
    e.runtime.mount('summary','project-analysis',{result,actionKey:'project-analysis'});
    await e.until(()=>e.nodes('summary').some(n=>n.type==='ZhikeLink'));
    assert.equal(e.nodes('summary').filter(n=>n.type==='MetricReadout').length,3);
    const links=e.nodes('summary').filter(n=>n.type==='ZhikeLink');assert.equal(links.length,1);
    const destination=links[0].props.destination;assert.equal(destination.pageSlug,'project-workbench');assert.equal(destination.params.projectId,'p1');assert.equal(destination.params.readOnly,'1');
    assert.equal(e.calls.length,0);
    e.runtime.mount('page',destination.pageSlug,{params:destination.params});
    await e.until(()=>e.text('page').includes('项目甲'));
    assert.ok(e.calls.some(c=>c.entry==='server/functions/read-project-workbench'&&c.args[0].projectId==='p1'));
    await setTimeout(25);assert.ok(!e.calls.some(c=>c.entry.includes('refresh')));assert.deepEqual(e.errors,[]);
    e.runtime.unmount('page');e.trees.delete('page');f.hideProject();
    e.runtime.mount('page',destination.pageSlug,{params:destination.params});
    await e.until(()=>e.calls.filter(c=>c.entry==='server/functions/read-project-workbench').length===2);
    await setTimeout(25);assert.ok(!e.text('page').includes('项目甲'));assert.ok(!e.calls.some(c=>c.entry.includes('refresh')));
  } finally {e.runtime.unmount('summary');e.runtime.unmount('page');}
});
test('经营摘要链接保留客户/维度/快照；只读承接页不刷新、失效不回全局',async()=>{
  const value=analyzeEconomics({status:'ready',epoch:'e',capturedAt:'2026-10-21T00:00:00Z',expiresAt:'2026-10-28T00:00:00Z',currencyCode:'CNY',completed:1,total:1,items:[{id:'p1',code:'P1',name:'项目甲',customerId:'c1',accountId:'a1',accountName:'客户甲',income:100,cost:null,grossProfit:40,received:0,progressRate:0}]},{view:'profit',accountId:'a1'},'2026-10-21');
  let fail=false;const e=guest(async(entry,args)=>{assert.equal(entry,'server/functions/read-operating-action');assert.deepEqual(args[0].subject,{object:'accounts',recordId:'a1'});assert.equal(args[0].view,'profit');assert.equal(args[0].snapshot,value.snapshot);if(fail)throw Error('operating_analysis_snapshot_changed');return value;});
  try{
    e.runtime.mount('summary','operating-analysis',{result:value,actionKey:'operating-analysis'});await e.until(()=>e.nodes('summary').some(n=>n.type==='ZhikeLink'));
    const link=e.nodes('summary').find(n=>n.type==='ZhikeLink');assert.equal(link.props.destination.pageSlug,'operating-report');assert.deepEqual(link.props.destination.params,operatingReportParams(value));
    assert.equal(e.nodes('summary').filter(n=>n.type==='MetricReadout').length,3);assert.equal(e.calls.length,0);
    e.runtime.mount('page','operating-report',{params:link.props.destination.params});await e.until(()=>e.text('page').includes('项目甲'));assert.equal(e.calls.length,1);
    e.runtime.unmount('page');e.trees.delete('page');fail=true;e.runtime.mount('page','operating-report',{params:link.props.destination.params});await e.until(()=>e.text('page').includes('原经营快照已变化'));assert.ok(!e.text('page').includes('项目甲'));assert.equal(e.calls.length,2);assert.deepEqual(e.errors,[]);
  }finally{e.runtime.unmount('page');e.runtime.unmount('summary');}
});
