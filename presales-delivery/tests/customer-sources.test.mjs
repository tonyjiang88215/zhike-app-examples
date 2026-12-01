import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
import {platform} from './helpers/platform.mjs';
import {businessContextFixture,observedAt} from './helpers/business-context.mjs';
const {DeliveryStore}=await domain('../server/store');
const {CustomerSources}=await domain('../server/customer-sources');
const requestInput={opportunityId:'opp-1',operationId:'capture-1',startedAt:Date.parse(observedAt),title:'客户补充',text:'  客户原话：首期10个项目、40人。\n上线日期仍待双方确认。\n'};
function setup(){
  const host=platform(),crm=businessContextFixture(),receipts=new Map(),values=new Map(),calls=[];let lost=false;
  const request=async(path,method='GET',body,key)=>{
    calls.push({path,method,key});
    if(path==='/notes'&&method==='POST'){
      assert(key);assert.deepEqual(body.relatedRecords,[{objectSlug:'opportunities',recordId:'opp-1'}]);
      if(receipts.has(key)){const old=receipts.get(key);assert.deepEqual(body,old.body);return structuredClone(crm.data.notes[old.id]);}
      const noteId=`created-${receipts.size+1}`,note={id:{workspaceId:'workspace-1',noteId},title:body.title,content:body.content,createdAt:observedAt,updatedAt:observedAt,relatedRecords:body.relatedRecords};
      receipts.set(key,{id:noteId,body:structuredClone(body)});crm.data.notes[noteId]=note;
      if(lost){lost=false;throw Object.assign(new Error('response lost'),{status:502});}return structuredClone(note);
    }
    if(path.startsWith('/notes/')||path.startsWith('/activities/')||path.startsWith('/objects/')&&!path.includes('/files'))return crm.request(path,method,body);
    return host.ports().request(path,method,body,key);
  };
  const ports={...host.ports(),request,now:()=>observedAt},store=new DeliveryStore(ports),kv={get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},delete:async k=>{values.delete(k);}},service=new CustomerSources(store,{...ports,kv});
  return {host,crm,receipts,values,calls,store,service,loseNext:()=>{lost=true;}};
}
test('客户补充Note→精确回读→来源引用→prepare→刷新，同操作只建一条Note且不确认需求',async()=>{
  const f=setup(),first=await f.service.capture(requestInput);assert.equal(first.status,'saved');assert.equal(f.receipts.size,1);
  const source=first.state.sources.find(s=>s.recordSource);assert.equal(source.text,requestInput.text);assert.equal(source.recordSource.recordId,'created-1');
  const p=await f.store.currentPreparation('opp-1');assert.equal(p.sources.find(s=>s.id===source.id).text,requestInput.text);
  assert.equal(first.state.commitment,null);assert.equal(first.state.requirements.length,0);
  assert.deepEqual((await f.service.capture(requestInput)).state,first.state);assert.equal(f.receipts.size,1);
  assert.deepEqual(await f.store.load('opp-1'),first.state);assert.equal(await f.service.pending({opportunityId:'opp-1'}),null);
});
test('创建响应丢失不称失败未写；刷新恢复原操作重试，不重复Note',async()=>{
  const f=setup();f.loseNext();const result=await f.service.capture(requestInput);assert.equal(result.status,'unconfirmed');assert.equal(f.receipts.size,1);assert.equal(await f.store.load('opp-1'),null);
  const pending=await f.service.pending({opportunityId:'opp-1'});assert.deepEqual(pending.request,requestInput);
  const done=await f.service.capture(pending.request);assert.equal(done.status,'saved');assert.equal(f.receipts.size,1);
});
test('Note成功而App失败明确回执，保留输入并可用同一操作恢复',async()=>{
  const f=setup();f.host.db.failUpload=true;const result=await f.service.capture(requestInput);
  assert.equal(result.status,'note_saved');assert.equal(result.note.recordId,'created-1');assert.equal(result.state,undefined);assert.equal(await f.store.load('opp-1'),null);
  assert.equal((await f.service.pending({opportunityId:'opp-1'})).request.text,requestInput.text);
  f.host.db.failUpload=false;const done=await f.service.capture(requestInput);assert.equal(done.status,'saved');assert.equal(f.receipts.size,1);
});
test('已有Note／Activity直接用于文书，不另建笔记，不信任客户端正文',async()=>{
  const f=setup();const input={opportunityId:'opp-1',kind:'notes',recordId:'note-1'};
  const first=await f.service.use(input);assert.equal(first.sources.find(s=>s.recordSource).text,f.crm.data.notes['note-1'].content);
  assert.deepEqual(await f.service.use(input),first);assert.equal(f.receipts.size,0);
  const next=await f.service.use({opportunityId:'opp-1',kind:'activities',recordId:'activity-1'});assert.equal(next.sources.filter(s=>s.recordSource).length,2);
  await assert.rejects(f.service.use({...input,text:'伪造正文'}));await assert.rejects(f.service.use({...input,recordId:'note-2'}));
});
test('原文变化新增版本，旧稿与确认不变；新起稿不引用旧版本',async()=>{
  const f=setup();const first=await f.service.use({opportunityId:'opp-1',kind:'notes',recordId:'note-1'}),old=first.sources.find(s=>s.recordSource);
  f.crm.data.notes['note-1'].content='最新补充：本期5个项目。';
  await assert.rejects(f.store.currentPreparation('opp-1'));
  const next=await f.service.refresh('opp-1'),p=await f.store.currentPreparation('opp-1');
  assert.equal(next.sources.find(s=>s.id===old.id).text,old.text);assert.equal(p.sources.filter(s=>s.recordSource).length,1);assert.equal(p.sources.find(s=>s.recordSource).text,'最新补充：本期5个项目。');
  assert.deepEqual(next.artifacts,first.artifacts);assert.deepEqual(next.requirements,first.requirements);assert.equal(next.commitment,null);
});
test('撤权后App快照不泄露原文，角色失败在Note创建之前；同键换输入拒绝',async()=>{
  const f=setup();await f.service.capture(requestInput);
  await assert.rejects(f.service.capture({...requestInput,text:'换内容'}));assert.equal(f.receipts.size,1);
  f.crm.overrides.set('/notes/created-1',403);await assert.rejects(f.store.load('opp-1'));
  const g=setup();await g.store.save({opportunityId:'opp-1',basis:0,operationId:'practice',command:{type:'practice'}});g.host.db.member='delivery';
  await assert.rejects(g.service.capture(requestInput));assert.equal(g.receipts.size,0);
  const h=setup();await assert.rejects(h.service.capture({...requestInput,actor:'other'}));assert.equal(h.receipts.size,0);
});
