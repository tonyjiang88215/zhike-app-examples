import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import { build } from 'esbuild';
const built=await build({entryPoints:['src/server/customer-business-cache.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'ports',setup(p){
 p.onResolve({filter:/@77-zhike\/app-sdk\/server$/},()=>({path:'sdk',namespace:'fixture'}));
 p.onResolve({filter:/business-view\.js$/},()=>({path:'scope',namespace:'fixture'}));
 p.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='sdk'?`
 export const getCurrentUser=()=>globalThis.cc.user; export const getWorkspaceConnection=()=>globalThis.cc.connection;
 export const getSetting=async()=>({value:globalThis.cc.epoch?{epoch:globalThis.cc.epoch}:null,revision:1});
 export const kv={get:async key=>globalThis.cc.store.get(key)??null,set:async(key,value,options)=>{globalThis.cc.sets.push({key,value,options});if(globalThis.cc.failWrite)throw new Error('runtime_kv_unavailable');globalThis.cc.store.set(key,value);}};`
 :`export const readCustomerBusinessCacheScope=async()=>{if(globalThis.cc.denied)throw new Error('record_not_found');return{identity:[globalThis.cc.mapping],customerId:'erp-a',verify:async()=>{globalThis.cc.verifies++;if(globalThis.cc.hidden)throw new Error('customer_cache_not_visible');}};};`}));
}}]});
const {cachedCustomer}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
function setup(){globalThis.cc={user:{workspaceMemberId:'member-a'},connection:{id:'connection-a',generation:1},mapping:1,store:new Map(),sets:[],verifies:0};}
const summary=()=>({source:'qiqi',recordId:'account-a',erpCustomerId:'erp-a',dataVisibility:'visible',contracts:[],contractAmount:800000,receivedAmount:240000});
const financial=()=>({recordId:'account-a',status:'ready',projects:[],currencies:[],businessSnapshot:summary(),forward:{hours:80,remaining:704}});
const input={recordId:'account-a'};
const call=(load,opts=input)=>cachedCustomer('financial',opts,load);
test('临时ERP故障快照不进入7天缓存，既有权限缺口仍可保存',async()=>{
 setup();let loads=0;
 const partial=async()=>{loads++;return {...financial(),sources:{invoice:{status:'unavailable',code:'qiqi_http_429'}}};};
 const first=await call(partial);assert.equal(first.cacheInfo.stored,false);await call(partial);assert.equal(loads,2);
 const forwardPartial=await call(async()=>({...financial(),forward:{sources:{laborActual:{status:'unavailable',code:'qiqi_http_503'}}}}));assert.equal(forwardPartial.cacheInfo.stored,false);
 const collision=await call(async()=>({...financial(),sources:{laborActual:{status:'unavailable',code:'qiqi_http_429'}},forward:{sources:{laborActual:{status:'ready'}}}}));assert.equal(collision.cacheInfo.stored,false);
 const denied=await call(async()=>({...financial(),sources:{ledger:{status:'unavailable',code:'qiqi_object_access_denied'}}}));assert.equal(denied.cacheInfo.stored,true);
});
test('旧版本保存的临时故障快照也必须重新读取',async()=>{
 setup();await call(async()=>financial());const key=[...cc.store.keys()].find(k=>k.endsWith(':financial'));const m=JSON.parse(cc.store.get(key));
 const stale=JSON.stringify({...financial(),sources:{invoice:{status:'unavailable',code:'qiqi_http_429'}}});m.parts=1;m.digest=createHash('sha256').update(stale).digest('hex');cc.store.set(`${key}:${m.batch}:0`,stale);cc.store.set(key,JSON.stringify(m));
 let loads=0;const fresh=await call(async()=>{loads++;return financial();});assert.equal(loads,1);assert.equal(fresh.cacheInfo.hit,false);assert.equal(fresh.cacheInfo.stored,true);
});
test('7天完整快照跨执行KV命中，摘要复用同批快照且命中不续期',async()=>{setup();let reads=0;const load=async()=>{reads++;return financial();};
 const first=await call(load),writes=cc.sets.length;assert.equal(first.cacheInfo.stored,true);assert.equal(first.cacheInfo.hit,false);
 const repeat=await call(load);assert.equal(reads,1);assert.equal(repeat.cacheInfo.hit,true);assert.equal(cc.verifies,1);assert.equal(cc.sets.length,writes);
 assert.equal(repeat.cacheInfo.capturedAt,first.cacheInfo.capturedAt);assert.equal(Date.parse(first.cacheInfo.expiresAt)-Date.parse(first.cacheInfo.capturedAt),604800000);
 const s=await cachedCustomer('summary',input,()=>{throw Error('must-use-full-snapshot');});assert.equal(s.receivedAmount,240000);assert.ok(s.financialSnapshot,'已存在完整KV快照时摘要也携带同批明细');assert.equal(s.financialSnapshot.cacheInfo.capturedAt,first.cacheInfo.capturedAt);assert.equal(s.cacheInfo.capturedAt,first.cacheInfo.capturedAt);
 assert.ok(cc.sets.every(x=>x.options.ttlInSeconds>604790&&x.options.ttlInSeconds<=604800));
});
test('当前成员、Connection、人员/客户映射和维护epoch隔离，不跨自然人复用',async()=>{setup();let reads=0;const load=async()=>{reads++;return financial();};
 await call(load);await call(load);assert.equal(reads,1);cc.user.workspaceMemberId='member-b';await call(load);assert.equal(reads,2);
 cc.connection.generation=2;await call(load);assert.equal(reads,3);cc.mapping=2;await call(load);assert.equal(reads,4);
 cc.epoch=crypto.randomUUID();await call(load);assert.equal(reads,5);
});
test('64KiB以上中文快照按UTF8分片，完整后才发布；缺片/摘要错误/到期不会返回部分数据',async()=>{setup();let reads=0;
 const load=async()=>{reads++;return {...financial(),note:'中文🙂'.repeat(20000)};}; const first=await call(load);assert.equal(first.cacheInfo.stored,true);
 assert.ok(cc.sets.every(x=>Buffer.byteLength(x.value)<=60*1024));const repeated=await call(load);assert.equal(reads,1);assert.equal(repeated.note,first.note);
 const manifestKey=[...cc.store.keys()].find(k=>k.endsWith(':financial'));let manifest=JSON.parse(cc.store.get(manifestKey));
 cc.store.delete(`${manifestKey}:${manifest.batch}:0`);await call(load);assert.equal(reads,2);
 manifest=JSON.parse(cc.store.get(manifestKey));manifest.digest='0'.repeat(64);cc.store.set(manifestKey,JSON.stringify(manifest));await call(load);assert.equal(reads,3);
 manifest=JSON.parse(cc.store.get(manifestKey));manifest.capturedAt=new Date(Date.now()-604801000).toISOString();manifest.expiresAt=new Date(Date.now()-1000).toISOString();cc.store.set(manifestKey,JSON.stringify(manifest));await call(load);assert.equal(reads,4);
});
test('KV不可用回退真实读取，不误称预热已保存；CRM或ERP失权不能读旧缓存',async()=>{setup();await call(async()=>financial());
 cc.denied=true;await assert.rejects(call(()=>{throw Error('must-not-load');}),/record_not_found/);cc.denied=false;cc.hidden=true;
 await assert.rejects(call(()=>{throw Error('must-not-load');}),/customer_cache_not_visible/);cc.hidden=false;cc.failWrite=true;
 const fresh=await call(async()=>financial(),{...input,forceRefresh:true});assert.notEqual(fresh.cacheInfo?.stored,true);
});
test('强制刷新换generation，迟到旧读取不能覆盖新缓存；同执行并发合并且捕获日保留',async()=>{setup();let release;const old=call(()=>new Promise(resolve=>{release=resolve;}));
 while(!release)await new Promise(resolve=>setImmediate(resolve));const newer=await call(async()=>({...financial(),value:2}),{...input,forceRefresh:true});
 release({...financial(),value:1});await old;const hit=await call(()=>{throw Error('must-hit-new');});assert.equal(hit.value,2);assert.equal(hit.cacheInfo.capturedAt,newer.cacheInfo.capturedAt);
 cc.epoch=crypto.randomUUID();let loads=0;const values=await Promise.all([call(async()=>{loads++;return financial();}),call(async()=>{loads++;return financial();})]);assert.equal(loads,1);assert.equal(values[0],values[1]);
});
