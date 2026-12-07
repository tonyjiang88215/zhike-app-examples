import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {parseGraphqlListQuery} from './helpers/graphql-mock.mjs';
import {compileQiqiErpSelection, queryQiqiErpList} from './helpers/runtime-sdk.mjs';
const require=createRequire(new URL('../package.json',import.meta.url)),{build}=require('esbuild');
const built=await build({entryPoints:[new URL('../src/server/project-execution-cache.ts',import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'neutral',external:['@77-zhike/app-sdk/server'],plugins:[{name:'ports',setup(p){p.onResolve({filter:/\/erp-api\.js$/},a=>({path:'erp-api',external:true}));}}]});
function fixture(){
 const values=new Map(),ttls=[];let member='m1',generation='g1',mapping=1,epoch='epoch1',visible=true,calls=0,loads=0,broken=false, gate=null, taskRows=[];
 const value={project:{id:'p1',code:'P1',stages:{status:'ready',data:[]}},tasks:{status:'ready',data:[]},reports:{status:'ready',data:[]},deliverables:{status:'ready',data:[]},readAt:new Date().toISOString(),asOfDate:'2026-10-19'};
 const port={'@77-zhike/app-sdk/server':{compileQiqiErpSelection,queryQiqiErpList,getCurrentUser:()=>({workspaceMemberId:member}),getWorkspaceConnection:()=>({id:'c1',generation}),getSetting:async()=>({value:{epoch}}),kv:{get:async k=>values.get(k)??null,set:async(k,v,o)=>{if(broken)throw Error('runtime_kv_unavailable');values.set(k,v);ttls.push(o.ttlInSeconds);}}},'erp-api':{createWorkspaceMemberErp:async()=>({externalTenantId:'t1',mapping:{linkId:'l1',revision:mapping,externalId:member},erp:{async graphql(body){calls++;const q=parseGraphqlListQuery(body);if(q.objectType!=='Project'){const rows=q.objectType==='WorkTask'?taskRows:[];return {rows,total:{count:rows.length}};}const list=visible?[{id:'p1',code:'P1',billStatus:'BillStatus.effective',stages:value.project.stages.data.filter(x=>x.id!=='not-visible').map(x=>({id:x.id})),progress:value.reports.data??[],deliverables:[]}]:[];return {rows:list,total:{count:list.length}};}}})}};
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(n=>port[n],m,m.exports);
 return {values,ttls,read:()=>m.exports.readCachedProjectExecution({projectId:'p1'},async()=>{loads++;const result=structuredClone(value);if(gate)await gate;return result;}),counts:()=>({calls,loads}),value,set:(k,v)=>{if(k==='member')member=v;if(k==='generation')generation=v;if(k==='mapping')mapping=v;if(k==='epoch')epoch=v;if(k==='visible')visible=v;if(k==='broken')broken=v;if(k==='gate')gate=v;if(k==='taskRows')taskRows=v;}};
}
test('执行资料缓存一周，命中不重复完整读取，保留原始时间、0和未知；每次仍核验当前项目可见性',async()=>{const f=fixture();const a=await f.read(),b=await f.read();assert.equal(f.counts().loads,1);assert.equal(f.counts().calls,7);assert.equal(a.readAt,b.readAt);assert.equal(b.cacheInfo.hit,true);assert.ok(f.ttls.every(v=>v>604790&&v<=604800));f.set('visible',false);await assert.rejects(f.read(),/project_not_visible/);assert.equal(f.counts().loads,1);});
test('同连接跨人员和映射复用，连接代次与清空仍失效',async()=>{const f=fixture();await f.read();for(const [k,v] of [['member','m2'],['mapping',2]]){f.set(k,v);assert.equal((await f.read()).cacheInfo.hit,true);}assert.equal(f.counts().loads,1);for(const [k,v] of [['generation','g2'],['epoch','epoch2']]){f.set(k,v);await f.read();}assert.equal(f.counts().loads,3);});
test('共享缓存不能把较小来源范围当作完整数据，包括旧缓存为空',async()=>{const f=fixture();await f.read();f.set('member','m2');f.value.project.stages.data=[{id:'s2'}];const expanded=await f.read();assert.equal(expanded.cacheInfo.hit,false);assert.equal(expanded.project.stages.data.length,1);assert.equal(f.counts().loads,2);});
test('失败来源和KV故障不固化，坏缓存回源',async()=>{const f=fixture();f.value.reports={status:'unavailable',code:'project_source_unavailable'};await f.read();await f.read();assert.equal(f.counts().loads,2);f.value.reports={status:'ready',data:[]};f.set('broken',true);const value=await f.read();assert.equal(value.project.id,'p1');assert.equal(value.cacheInfo.stored,false);f.set('broken',false);await f.read();for(const [k]of f.values)f.values.set(k,'invalid');await f.read();assert.equal(f.counts().loads,5);});

test('过期和清空后的晚返回不复活旧缓存，中文大记录分片不损坏',async()=>{
 const f=fixture();f.value.reports.data=[{id:'r1',text:'会议中客户提出范围变化😀'.repeat(18000)}];
 let release;f.set('gate',new Promise(r=>release=r));const old=f.read();await new Promise(r=>setImmediate(r));f.set('epoch','new-epoch');f.set('gate',null);const fresh=await f.read();release();await old;
 const hit=await f.read();assert.equal(hit.cacheInfo.hit,true);assert.equal(hit.reports.data[0].text,fresh.reports.data[0].text);assert.equal(f.counts().loads,2);
 for(const [k,v]of f.values){let x;try{x=JSON.parse(v);}catch{continue;}if(x?.version===1){x.capturedAt='2000-01-01T00:00:00.000Z';x.expiresAt='2000-01-08T00:00:00.000Z';f.values.set(k,JSON.stringify(x));}}
 await f.read();assert.equal(f.counts().loads,3);
});
test('命中仍核验子来源，撤掉阶段或汇报可见性不返回旧正文',async()=>{
 const f=fixture();f.value.project.stages.data=[{id:'not-visible'}];await f.read();await f.read();assert.equal(f.counts().loads,2);
});

test('目录真实SF入口命中缓存不重读完整阶段，当前页失权立即移除旧项目',async()=>{
 const {projectService,fixture}=await import('./helpers/project-workbench-fixture.mjs');
 const service=await projectService('src/server/functions/read-project-directory.server.ts');
 const f=fixture();const first=await service.default({offset:0});const second=await service.default({offset:0});
 assert.equal(first.items[0].stages.data[0].plannedHours,24);assert.equal(first.readAt,second.readAt);
 assert.equal(f.calls.filter(q=>q.fields.includes('ownerUserId')).length,1);
 f.port.request=async()=>({data:{list:[],page:{count:0}}});assert.deepEqual((await service.default({offset:0})).items,[]);
});

test('任务权限集合沿用只计叶任务的口径，父节点不会使共享缓存永久失效',async()=>{const f=fixture();f.set('taskRows',[{id:'parent',projectId:'p1',isLeaf:false},{id:'leaf',projectId:'p1',parentId:'parent'}]);f.value.tasks.data=[{id:'leaf'}];await f.read();f.set('member','m2');assert.equal((await f.read()).cacheInfo.hit,true);f.set('taskRows',[]);f.value.tasks.data=[];assert.equal((await f.read()).cacheInfo.hit,false);});
