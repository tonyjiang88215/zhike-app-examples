import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileQiqiErpSelection, queryQiqiErpList} from './helpers/runtime-sdk.mjs';
const require=createRequire(new URL('../package.json',import.meta.url)),{build}=require('esbuild');
const built=await build({entryPoints:[new URL('../src/server/operating-economics-cache.ts',import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'neutral',external:['@77-zhike/app-sdk/server'],plugins:[{name:'ports',setup(p){p.onResolve({filter:/\/(erp-api|customer-mapping|zhike-open-api|project-economics)\.js$/},a=>({path:a.path.split('/').at(-1),external:true}));}}]});
function fixture(count=21){
 const settings=new Map(),storage=new Map(),ttl=[],reports=[];let member='m1',mappingRevision=1,admin=true,visible=Array.from({length:count},(_,i)=>({id:`p${i}`,code:`XM${i}`,name:`项目${i}`,customerId:i%2?'c1':undefined,progressRate:0.35}));
 const sdk={compileQiqiErpSelection,queryQiqiErpList,getCurrentUser:()=>({workspaceMemberId:member}),getWorkspaceConnection:()=>({id:'connection',generation:'g1'}),requireWorkspaceAdmin:async()=>{if(!admin)throw new Error('forbidden');},
  getSetting:async key=>settings.get(key)??{key,value:null,revision:0},
  setSetting:async(key,value,{expectedRevision})=>{const old=settings.get(key);if((old?.revision??0)!==expectedRevision)throw new Error('conflict');const saved={key,value:structuredClone(value),revision:(old?.revision??0)+1};settings.set(key,saved);return saved;},
  kv:{get:async key=>storage.get(key)??null,set:async(key,value,opt)=>{storage.set(key,value);ttl.push(opt.ttlInSeconds);},delete:async key=>storage.delete(key)}};
 const modules={'@77-zhike/app-sdk/server':sdk,'erp-api.js':{createWorkspaceMemberErp:async id=>{assert.equal(id,member);return {externalTenantId:'tenant',mapping:{linkId:`link-${member}`,revision:mappingRevision,externalId:`user-${member}`},erp:{async graphql(){return{rows:visible,total:{count:visible.length}};}}};}},
  'customer-mapping.js':{findCustomerSet:async()=>({id:'set'})},'zhike-open-api.js':{listRecords:async()=>({items:[{recordId:'a1',displayLabel:'客户一'}],nextCursor:null}),listLinks:async()=>({items:[{localId:'a1',externalId:'c1'}],nextCursor:null})},
  'project-economics.js':{readProjectEconomics:async input=>{reports.push(input);if(f.onReport)await f.onReport();return{projects:input.projectIds.map(id=>visible.find(p=>p.id===id)),report:{projects:input.projectIds.map(id=>({projectCode:visible.find(p=>p.id===id).code,metrics:{'主营业务收入':100,'主营业务成本':50,'毛利':-10,'收款':0}}))}};}}};
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(name=>{assert.ok(modules[name],name);return modules[name];},m,m.exports);
 const f={api:m.exports,settings,storage,ttl,reports,onReport:null,setMember:v=>{member=v;},setMapping:v=>{mappingRevision=v;},setAdmin:v=>{admin=v;},renameCode:(id,code)=>{visible.find(p=>p.id===id).code=code;},hide:id=>{visible=visible.filter(p=>p.id!==id);},sdk};
 f.configure=async()=>f.api.manageOperatingEconomics({action:'save',expectedRevision:0,reportDefinitionId:'report1',currencyCode:'CNY'});
 return f;
}
test('后台分批、整批发布、一周缓存命中不拉报表，当前映射和权限重新生效',async()=>{
 const f=fixture();await f.configure();assert.equal((await f.api.readOperatingEconomics()).status,'empty');
 const first=await f.api.refreshOperatingEconomics();assert.equal(first.status,'refreshing');assert.equal(first.completed,20);assert.equal(first.items.length,0);
 const done=await f.api.refreshOperatingEconomics();assert.equal(done.status,'ready');assert.equal(done.items.length,21);assert.deepEqual(f.reports.map(r=>r.projectIds.length),[20,1]);
 assert.ok(f.ttl.every(t=>t>604790&&t<=604800));assert.equal(Date.parse(done.expiresAt)-Date.parse(done.capturedAt),604800000);
 assert.equal(done.items.find(p=>p.id==='p1').accountId,'a1');assert.equal(done.items.find(p=>p.id==='p0').accountId,null);
 await f.api.readOperatingEconomics();await f.api.refreshOperatingEconomics();assert.equal(f.reports.length,2);
 f.hide('p1');const filtered=await f.api.readOperatingEconomics();assert.equal(filtered.items.some(p=>p.id==='p1'),false);assert.equal(f.reports.length,2);
 f.setMember('m2');assert.equal((await f.api.readOperatingEconomics()).status,'ready');f.setMember('m1');f.setMapping(2);assert.equal((await f.api.readOperatingEconomics()).status,'ready');assert.equal(f.reports.length,2);
});
test('管理员清空立即失效，迟到刷新不能重新发布旧缓存，非管理员不得清空',async()=>{
 const f=fixture(1),c=await f.configure();f.onReport=()=>f.api.manageOperatingEconomics({action:'clear',expectedRevision:c.revision});
 await assert.rejects(f.api.refreshOperatingEconomics(),/operating_economics_cache_cleared/);assert.equal((await f.api.readOperatingEconomics()).status,'empty');
 f.setAdmin(false);await assert.rejects(f.api.manageOperatingEconomics({action:'clear',expectedRevision:c.revision+1}),/forbidden/);
});
test('过期后不再返回金额，重建失败不固化零值或部分成功',async()=>{
 const f=fixture(1);await f.configure();await f.api.refreshOperatingEconomics();
 const entry=[...f.settings.values()].find(x=>x.value?.status==='complete');entry.value.expiresAt='2000-01-01T00:00:00.000Z';
 assert.equal((await f.api.readOperatingEconomics()).status,'empty');f.onReport=()=>{throw new Error('upstream_failed');};
 await assert.rejects(f.api.refreshOperatingEconomics(),/upstream_failed/);const state=await f.api.readOperatingEconomics();assert.equal(state.items.length,0);assert.notEqual(state.status,'ready');
});
test('中文业务编码不当作技术ID校验，缓存仍以真实项目ID查询及归属',async()=>{
 const f=fixture(1);f.renameCode('p0','里程碑演示001');await f.configure();
 const value=await f.api.refreshOperatingEconomics();assert.equal(value.status,'ready');assert.equal(value.items[0].code,'里程碑演示001');assert.deepEqual(f.reports[0].projectIds,['p0']);
});

test('较小可读范围生成的共享批次不能伪装为完整全局结果',async()=>{const f=fixture(2);await f.configure();await f.api.refreshOperatingEconomics();const entry=[...f.settings.values()].find(x=>x.value?.status==='complete');entry.value.ids=['p0'];entry.value.cursor=1;for(const [key,raw]of f.storage)f.storage.set(key,JSON.stringify(JSON.parse(raw).filter(p=>p.id==='p0')));f.setMember('m2');assert.equal((await f.api.readOperatingEconomics()).status,'empty');const fresh=await f.api.refreshOperatingEconomics();assert.equal(fresh.items.length,2);});
