import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { domain } from './helpers/domain.mjs';
import { platform } from './helpers/platform.mjs';
const { DeliveryStore }=await domain('../server/store');
const f=JSON.parse(await readFile('src/domain/scenario.json','utf8'));
const source=f.sources[0];
function setup(member='sales') {const p=platform();return {...p,store:new DeliveryStore(p.ports(member))};}
function save(store,basis,command,operationId=`op-${basis}`,opportunityId='opp-1') {return store.save({opportunityId,basis,command,operationId});}

test('FIT-PD-001：真实领域+附件+CAS+刷新，从初稿到交接/实施/验收',async()=>{
  const {store,ports}=setup();let s=null;
  const send=async(command,target=store)=>s=await save(target,s?.version ?? 0,command);
  for(const source of f.sources) await send({type:'source',source});
  const early=await store.template('opp-1','customer');await send({type:'adopt',candidate:early});
  assert.equal((await store.load('opp-1')).commitment,null);
  for(const requirement of f.requirements) {await send({type:'requirement',requirement});await send({type:'confirm-requirement',id:requirement.id,sourceId:'feedback-1'});}
  await assert.rejects(send({type:'adopt',candidate:early}),/已变化/);
  await send({type:'adopt',candidate:await store.template('opp-1','customer')});
  await send({type:'quote',title:'练习报价',lines:f.quoteLines,taxBasisPoints:600,priceSourceId:'price-1'});
  const doc=kind=>s.artifacts.find(a=>a.kind===kind).id;
  await send({type:'commit',solutionId:doc('solution'),scopeId:doc('scope'),handoverId:doc('handover'),quoteId:s.quotes[0].id,contractSourceId:'contract-1',deliveryOwnerId:'delivery'});
  const commitment=structuredClone(s.commitment), implementation=new DeliveryStore(ports('delivery'));
  await assert.rejects(send({type:'receive'}),/实施负责人/);
  await send({type:'receive'},implementation);
  await send({type:'answers',answers:{sponsor:f.answers.sponsor}},implementation);
  await send({type:'answers',answers:{cost:f.answers.cost,time:f.answers.time}},implementation);
  await send({type:'adopt',candidate:await implementation.template('opp-1','implementation')},implementation);
  await send({type:'adopt',candidate:await implementation.template('opp-1','acceptance')},implementation);
  assert.equal(s.acceptance,null);assert.deepEqual(s.results,{});
  for(const kind of ['blueprint','test','training','trial']) await send({type:'result',kind,text:'模拟回执',sourceId:'execution-1'},implementation);
  await send({type:'adopt',candidate:await implementation.template('opp-1','acceptance')},implementation);
  await send({type:'accept',contact:'林岚（模拟）',date:'2026-10-25',sourceId:'acceptance-1'},implementation);
  await send({type:'service-handover',ownerId:'delivery',sourceId:'acceptance-1'},implementation);
  const reloaded=await implementation.load('opp-1');assert.deepEqual(reloaded,s);assert.deepEqual(reloaded.commitment,commitment);assert.deepEqual(reloaded.answers,f.answers);
  const context=await implementation.preparation('opp-1','acceptance');
  assert.equal(context.name,reloaded.name);assert.equal((await implementation.currentPreparation('opp-1')).purpose,'acceptance');
  assert.deepEqual(context.acceptance,reloaded.acceptance);
  assert.deepEqual(context.serviceHandover,reloaded.serviceHandover);
});
test('FIT-PD-003：同商机并发最多一份发布，旧稿不覆盖',async()=>{
  const {store}=setup();const first=await save(store,0,{type:'source',source});
  const values=await Promise.allSettled([save(store,1,{type:'source',source:f.sources[1]},'save-a'),save(store,1,{type:'source',source:f.sources[2]},'save-b')]);
  assert.equal(values.filter(v=>v.status==='fulfilled').length,1);
  assert.equal((await store.load('opp-1')).sources.length,first.sources.length+1);
});
test('FIT-PD-003：不同商机索引冲突安全合并；两个正文均可恢复',async()=>{
  const {store}=setup();await Promise.all([save(store,0,{type:'source',source},'save-a'),save(store,0,{type:'source',source},'save-b','opp-2')]);
  assert.equal((await store.load('opp-1')).version,1);assert.equal((await store.load('opp-2')).version,1);
});
test('FIT-PD-003：同一操作并发/响应丢失幂等，改变同键请求拒绝',async()=>{
  const {store,db}=setup();db.lostResponse=true;
  const command={type:'source',source};await assert.rejects(save(store,0,command,'lost'),/响应丢失/);
  const count=db.uploads;assert.equal((await save(store,0,command,'lost')).version,1);assert.equal(db.uploads,count);
  await assert.rejects(save(store,0,{type:'source',source:f.sources[1]},'lost'),/内容或成员不同/);
  const result=await Promise.all([save(store,1,{type:'source',source:f.sources[1]},'parallel'),save(store,1,{type:'source',source:f.sources[1]},'parallel')]);
  assert.equal(result[0].version,2);assert.deepEqual(result[0],result[1]);
});
test('FIT-PD-001/003：上传失败不发布、损坏/MIME/根身份拒绝，不回退为空业务',async()=>{
  const {store,db}=setup();db.failUpload=true;await assert.rejects(save(store,0,{type:'source',source}),/上传失败/);assert.equal(await store.load('opp-1'),null);
  db.failUpload=false;await save(store,0,{type:'source',source});const ref=db.setting.value.heads['opp-1'],file=db.files.get(ref.fileId),old=structuredClone(file);
  for(const mutate of [v=>v.raw+='x',v=>v.metadata.mimeType='text/html',v=>v.metadata.recordId='opp-2',v=>v.metadata.name='wrong.txt',v=>v.metadata.sizeBytes++]) {
    db.files.set(ref.fileId,structuredClone(old));mutate(db.files.get(ref.fileId));await assert.rejects(store.load('opp-1'));
  }
});
test('FIT-PD-002/003：撤权不泄露标题/旧正文，隔离安装不沿用旧附件',async()=>{
  const {store,db}=setup();await save(store,0,{type:'source',source});db.denied.add('opp-1');
  assert.deepEqual((await store.list()).items,[]);await assert.rejects(store.load('opp-1'),/权限/);
  const other=setup();other.db.setting=structuredClone(db.setting);await assert.rejects(other.store.load('opp-1'),/不存在/);
  await assert.rejects(save(other.store,0,{type:'source',source,actor:'sales'}),/不存在/);
});

test('成果导出使用当前成员授权，只上传排版附件，不推进业务版本',async()=>{
  const {store,db}=setup();let s=await save(store,0,{type:'source',source});s=await save(store,s.version,{type:'adopt',candidate:await store.template('opp-1','customer')});
  const result=await store.exportArtifact({opportunityId:'opp-1',artifactId:s.artifacts[0].id});
  const file=db.files.get(result.fileId);assert(file.raw.includes('<!doctype html>'));assert(!file.raw.includes('<script>'));assert.equal((await store.load('opp-1')).version,s.version);
  db.denied.add('opp-1');await assert.rejects(store.exportArtifact({opportunityId:'opp-1',artifactId:s.artifacts[0].id}),/权限/);
});

test('无引用准备只取当前获权身份和索引版本，不下载正文；撤权仍拒绝，正文损坏仍由读取拒绝',async()=>{
 const {store,db,ports}=setup();await save(store,0,{type:'source',source});let files=0;
 const base=ports('sales'),light=new DeliveryStore({...base,request:async(...args)=>{if(args[0].includes('/files'))files++;return base.request(...args);},download:async(...args)=>{files++;return base.download(...args);}});
 assert.deepEqual(await light.authorize('opp-1'),{opportunityId:'opp-1',name:db.records.get('opp-1'),basis:1});assert.equal(files,0);
 db.files.values().next().value.raw='corrupt';await assert.rejects(light.load('opp-1'),/校验/);
 files=0;db.denied.add('opp-1');await assert.rejects(light.authorize('opp-1'),/权限/);assert.equal(files,0);
});
