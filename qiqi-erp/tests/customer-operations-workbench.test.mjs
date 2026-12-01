import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const functions = {};
for (const name of ['read-operating-summary','read-operating-workbench','read-operating-evidence']) {
 const result=await build({entryPoints:[`src/server/functions/${name}.server.ts`],bundle:true,write:false,format:'esm',platform:'node',alias:{'@77-zhike/app-sdk/server':resolve('tests/helpers/customer-operations-sdk.mjs')}});
 functions[name]=(await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)).default;
}
const original=globalThis.fetch;
afterEach(()=>{globalThis.fetch=original;});
const account=id=>({objectSlug:'accounts',recordId:id,displayLabel:`客户${id}`,values:{}});
const truth=id=>({record:{objectSlug:'accounts',recordId:id},data:{businessFacts:[{title:`${id}事实`,evidenceSummary:null,occurredAt:'2026-10-10T00:00:00Z',evidenceRefs:[`ref-${id}`]}],currentState:null,ongoingStates:[],contactDynamics:[],hasMoreBusinessFacts:false,availability:{status:'ready',reasons:[]},asOf:'2026-10-10T00:00:00Z'}});
const task=(id,accountId)=>({objectSlug:'tasks',recordId:id,displayLabel:'待办',values:{id,title:`任务${id}`,description:'原始描述',due_at:'2026-10-14T10:00:00Z',status:'Todo',related_records:[{objectSlug:'accounts',recordId:accountId}]}});
function fixture(options={}) {
 const calls=[];
 globalThis.fetch=async(url,init={})=>{
  const u=new URL(url),body=init.body?JSON.parse(init.body):null;calls.push({path:u.pathname,body});
  if(u.pathname.endsWith('/business-truth/query')) {if(options.truthError)return Response.json({code:'service_unavailable',requestId:'req-truth-read'},{status:503});assert.ok(body.records.length<=50);const rows=body.records.map(r=>truth(r.recordId)).reverse();if(options.corrupt)rows[0]=truth('outside');return Response.json({items:rows,asOf:'2026-10-10T00:00:00Z'});}
  if(u.pathname.endsWith('/business-truth/evidence/query'))return Response.json({items:body.items.map(i=>({...i,record:{...i.record,...(options.wrongEvidence?{recordId:'outside'}:{})},data:{sources:[{objectSlug:'notes',recordId:'n1',title:'记录',excerpt:'明确依据',occurredAt:null}],hasUnavailableSources:false,hasMoreSources:false}}))});
  if(/\/accounts\/records\/[^/]+$/.test(u.pathname))return Response.json(account(u.pathname.split('/').at(-1)));
  const slug=u.pathname.split('/').at(u.pathname.endsWith('/query') ? -3 : -2);
  if(['tasks','notes','activities'].includes(slug)) { assert.equal(init.method,'POST','关联资料必须走公开 query 投影'); assert.equal(body.limit,100); }
  if(slug==='accounts')return Response.json({items:Array.from({length:options.count??51},(_,i)=>account(`a${i}`)),nextCursor:null});
  if(slug==='tasks') {if(options.denyTasks)return Response.json({code:'insufficient_scope'},{status:403});if(options.cycle)return Response.json({items:[],nextCursor:'repeat'});return Response.json({items:[task('t1','a0'),task('t2','outside')],nextCursor:null});}
  if(slug==='opportunities')return Response.json({items:[],nextCursor:null});
  if(u.pathname.endsWith('/objects'))return Response.json({items:[]});
  if(u.pathname.endsWith('/objects/opportunities'))return Response.json({object:{objectSlug:'opportunities'},fields:[]});
  if(slug==='notes'&&options.denyNotes)return Response.json({code:'insufficient_scope'},{status:403});
  if(slug==='notes'&&options.note)return Response.json({items:[{objectSlug:'notes',recordId:'n1',displayLabel:'项目经营记录',values:{id:'n1',title:'任意标题的经营记录',content:'客户成功目标：测试标签不作为事实',created_at:'2026-10-11',related_records:[{objectSlug:'accounts',recordId:'a0'}]}}],nextCursor:null});
  if(slug==='notes'||slug==='activities')return Response.json({items:[],nextCursor:null});
  throw new Error(`unexpected ${u.pathname}`);
 };return calls;
}
test('CO-001:51客户50/1 batch，乱序按身份关联，任务不串客户',async()=>{
 const calls=fixture(),result=await functions['read-operating-workbench']({});assert.equal(result.items.length,51);assert.equal(result.items[0].truth.facts[0].title,'a0事实');assert.equal(result.items[0].actions[0].id,'t1');assert.equal(result.items[1].actions.length,0);assert.deepEqual(calls.filter(c=>c.body?.records).map(c=>c.body.records.length).sort((a,b)=>b-a),[50,1]);
});
test('CO-001:事实越界拒绝整批，独立任务保留',async()=>{
 fixture({count:2,corrupt:true});const result=await functions['read-operating-workbench']({});assert.ok(result.items.every(c=>c.truth.status==='unavailable'&&!c.truth.facts.length));assert.equal(result.items[0].actions[0].id,'t1');
});
test('CO-001:事实读取失败明确报告覆盖原因，独立任务与笔记继续可读',async()=>{
 fixture({count:1,truthError:true,note:true});
 const c=(await functions['read-operating-workbench']({})).items[0];
 assert.equal(c.truth.status,'unavailable');assert.deepEqual(c.truth.reasons,['api_read_failed']);
 assert.equal(c.actions[0].id,'t1');assert.equal(c.events.find(e=>e.kind==='note').id,'n1');
});
test('CO-001:任务403和循环分页不交付伪零条成功，事实独立可读',async()=>{
 for(const options of [{denyTasks:true},{cycle:true}]){fixture({count:1,...options});const result=await functions['read-operating-workbench']({});assert.equal(result.items[0].sourceStates.task,options.denyTasks?'denied':'unavailable');assert.equal(result.items[0].truth.status,'ready');assert.deepEqual(result.items[0].actions,[]);}
});
test('CO-003:精确ref回查客户身份；另客户响应拒绝',async()=>{
 const calls=fixture({count:1}),result=await functions['read-operating-evidence']({recordId:'a0',evidenceRefs:['ref-a0']});assert.equal(result.sources[0].recordId,'n1');assert.ok(calls[0].path.endsWith('/accounts/records/a0'));assert.equal(calls[1].body.items[0].evidenceRef,'ref-a0');fixture({count:1,wrongEvidence:true});await assert.rejects(functions['read-operating-evidence']({recordId:'a0',evidenceRefs:['ref-a0']}));
});

test('CO-001:任意笔记保留正文，不提取标签；笔记拒绝不影响事实',async()=>{
 fixture({count:1,note:true});let c=(await functions['read-operating-workbench']({})).items[0];
 assert.equal(c.events.find(e=>e.kind==='note').title,'任意标题的经营记录');assert.equal(c.context,null);assert.equal(c.pendingConditions,null);assert.equal(c.truth.facts[0].title,'a0事实');
 fixture({count:1,denyNotes:true});c=(await functions['read-operating-workbench']({})).items[0];assert.equal(c.sourceStates.note,'denied');assert.equal(c.truth.status,'ready');assert.equal(c.actions[0].id,'t1');
});

test('经营摘要不发起任务、笔记、沟通及报价读取；事实仍按可信身份批量关联', async () => {
 const calls=fixture({count:2,note:true});const result=await functions['read-operating-summary']();
 assert.equal(result.items[0].truth.facts[0].title,'a0事实');assert.equal(result.items[0].summaryOnly,true);
 assert.ok(result.items.every(c=>c.events.length===0));
 assert.equal(calls.some(c=>/\/(tasks|notes|activities)\//.test(c.path)),false);
 assert.equal(calls.some(c=>c.path.endsWith('/objects')),false);
});
test('选客复盘只交付指定客户，笔记正文不随复盘批次返回', async () => {
 fixture({count:2,note:true});const result=await functions['read-operating-workbench']({recordId:'a0'});
 assert.deepEqual(result.items.map(c=>c.id),['a0']);
 const note=result.items[0].events.find(e=>e.kind==='note');assert.equal(note.body,'');assert.equal(note.bodyRead,false);
 assert.equal(result.items[0].actions[0].body,'原始描述');
});
