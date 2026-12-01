import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {DocumentPdfs}=await domain('../server/document-pdf');
function fixture(){
 const doc={id:'doc-2-0',kind:'solution',title:'售前方案（模拟）',content:'培训日期待双方确认。模拟服务费53,000元。',sourceIds:['s1'],createdAt:'2026-10-25T08:00:00Z',basis:1};
 const state={opportunityId:'opp-1',name:'海岳（模拟）',artifacts:[doc],sources:[{id:'s1',title:'客户反馈（模拟）'}],version:2,commitment:null,acceptance:null};
 const settings=new Map(),jobs=new Map();let actor='sales',denied=false,lost=false,creates=0;
 const ports={memberId:()=>actor,now:()=> '2026-10-26T08:00:00Z',getSetting:async key=>structuredClone(settings.get(key)??{value:null,revision:0}),setSetting:async(key,value,revision)=>{const old=settings.get(key)??{revision:0};assert.equal(old.revision,revision);settings.set(key,{value:structuredClone(value),revision:revision+1});},request:async(path,method,body,key)=>{
  if(path==='/document-renders'){let job=[...jobs.values()].find(j=>j.key===key);if(!job){creates++;job={key,request:body,jobId:'job-'+creates,status:'queued',output:null,error:null};jobs.set(job.jobId,job);}if(lost){lost=false;throw new Error('响应丢失');}return structuredClone(job);}
  const [,id,part]=path.slice(1).split('/');const job=jobs.get(id);assert(job,'应读取本成员创建的Job');
  if(part==='source')return {documentRef:id,sourceHash:'a'.repeat(64),pdfHash:'b'.repeat(64),files:job.request.source.files};
  return structuredClone(job);
 }};
 const store={load:async id=>{if(denied)throw new Error('已撤权');assert.equal(id,'opp-1');return structuredClone(state);}};
 return {state,doc,jobs,settings,pdf:new DocumentPdfs(store,ports),ports,actor:v=>{actor=v;},deny:()=>{denied=true;},lose:()=>{lost=true;},creates:()=>creates,complete:id=>Object.assign(jobs.get(id),{status:'succeeded',output:{documentRef:id,fileName:'售前方案.pdf',pageCount:2,sizeBytes:1024,expiresAt:'2026-11-02T08:00:00Z'}})};
}
test('保存稿→异步Job→核验同稿→版本关联，生成和刷新不改变业务状态',async()=>{
 const f=fixture(),before=structuredClone(f.state),input={opportunityId:'opp-1',artifactId:f.doc.id};
 assert.equal(await f.pdf.status(input),null);
 const first=await f.pdf.create({...input,operationId:'create-1'});assert.equal(first.job.status,'queued');
 assert.equal(f.jobs.get(first.job.jobId).request.source.kind,'files');
 assert.equal((await f.pdf.create({...input,operationId:'create-2'})).job.jobId,first.job.jobId);assert.equal(f.creates(),1);
 f.complete(first.job.jobId);const ready=await f.pdf.status(input);
 assert.equal(ready.job.status,'succeeded');assert.equal(ready.artifactId,f.doc.id);assert.equal(ready.materialVersion,1);assert.equal(ready.pdfHash,'b'.repeat(64));
 assert.deepEqual(f.state,before);
 f.state.artifacts.push({...f.doc,id:'doc-3-0',content:'另存的新稿（模拟）'});
 assert.equal(await f.pdf.status({opportunityId:'opp-1',artifactId:'doc-3-0'}),null);
 assert.equal((await f.pdf.status(input)).job.jobId,first.job.jobId);
 f.actor('delivery');assert.equal(await f.pdf.status(input),null);
 f.deny();await assert.rejects(f.pdf.status(input),/撤权/);
});
test('创建响应丢失重用已保存意图与幂等键，失败不伪完成，篡改源码拒绝',async()=>{
 const f=fixture(),input={opportunityId:'opp-1',artifactId:f.doc.id};f.lose();
 await assert.rejects(f.pdf.create({...input,operationId:'create-1'}),/响应丢失/);
 const resumed=await f.pdf.status(input);assert.equal(f.creates(),1);assert.equal(resumed.job.status,'queued');
 const job=f.jobs.get(resumed.job.jobId);job.status='failed';job.error={code:'print_check_failed'};
 assert.equal((await f.pdf.status(input)).job.status,'failed');
 const retry=await f.pdf.create({...input,operationId:'create-2'});assert.notEqual(retry.job.jobId,job.jobId);
 f.complete(retry.job.jobId);f.jobs.get(retry.job.jobId).request.source.files['index.html']+='<p>新增义务</p>';
 await assert.rejects(f.pdf.status(input),/原稿|源码|一致/);
});
test('取消和过期的文件不得复用为就绪成果，可重新生成且保留业务原稿',async()=>{
 const f=fixture(),input={opportunityId:'opp-1',artifactId:f.doc.id},before=structuredClone(f.state);
 const first=await f.pdf.create({...input,operationId:'create-1'});
 f.jobs.get(first.job.jobId).status='cancelled';
 assert.equal((await f.pdf.status(input)).job.status,'cancelled');
 const next=await f.pdf.create({...input,operationId:'create-2'});assert.notEqual(next.job.jobId,first.job.jobId);
 f.complete(next.job.jobId);await f.pdf.status(input);
 f.ports.now=()=> '2026-11-03T08:00:00Z';
 const expired=await f.pdf.status(input);assert.equal(expired.expired,true);
 const regenerated=await f.pdf.create({...input,operationId:'create-3'});
 assert.equal(regenerated.job.status,'queued');assert.notEqual(regenerated.job.jobId,next.job.jobId);
 assert.deepEqual(f.state,before);
});
test('排版请求改变不复用旧PDF，重新生成独立文件，原文与旧文件均保留',async()=>{
 const f=fixture(),input={opportunityId:'opp-1',artifactId:f.doc.id};
 const first=await f.pdf.create({...input,operationId:'old-layout'});f.complete(first.job.jobId);await f.pdf.status(input);
 const original=structuredClone(f.doc),oldRequest=structuredClone(f.jobs.get(first.job.jobId).request);
 f.state.name='同一商机更新后的显示名';
 assert.equal(await f.pdf.status(input),null,'源码/排版请求已变，不能显示旧PDF已核对当前同稿');
 const next=await f.pdf.create({...input,operationId:'new-layout'});
 assert.notEqual(next.job.jobId,first.job.jobId);assert.equal(f.creates(),2);
 assert.deepEqual(f.doc,original);assert.deepEqual(f.jobs.get(first.job.jobId).request,oldRequest);assert.equal(f.jobs.get(first.job.jobId).status,'succeeded');
 assert.equal(Object.keys(f.settings.get('delivery-pdfs-v1').value.items).length,2);
});
test('旧格式PDF索引保留，新排版入口生成一次新文件后稳定复用',async()=>{
 const f=fixture(),input={opportunityId:'opp-1',artifactId:f.doc.id};
 const first=await f.pdf.create({...input,operationId:'old-renderer'});f.complete(first.job.jobId);await f.pdf.status(input);
 const index=f.settings.get('delivery-pdfs-v1'),row=Object.values(index.value.items)[0];index.value.items={[`${input.opportunityId}:${input.artifactId}:sales`]:row};
 assert.equal(await f.pdf.status(input),null);
 const next=await f.pdf.create({...input,operationId:'new-renderer'});
 assert.notEqual(next.job.jobId,first.job.jobId);assert.equal(Object.keys(f.settings.get('delivery-pdfs-v1').value.items).length,2);
 assert.equal((await f.pdf.create({...input,operationId:'same-renderer-retry'})).job.jobId,next.job.jobId);assert.equal(f.creates(),2);
});
