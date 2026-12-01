import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
import {businessContextFixture,observedAt} from './helpers/business-context.mjs';
const {BusinessContextReader}=await domain('../server/business-context');
const setup=()=>{const f=businessContextFixture();return {...f,reader:new BusinessContextReader(f.ports)};};

test('只读资料以Schema投影字段，直接关联沟通回查原文，保留事实部分覆盖',async()=>{
  const f=setup(),context=await f.reader.read({opportunityId:'opp-1'});
  assert.equal(context.observedAt,observedAt);assert.equal(context.opportunity.recordId,'opp-1');
  assert.deepEqual(context.opportunity.fields.map(f=>f.fieldSlug),['name','account_id','stage']);
  assert.equal(context.opportunity.fields.find(f=>f.fieldSlug==='stage').displayValue,'需求沟通');
  assert(!JSON.stringify(context).includes('绝不能暴露'));assert(!JSON.stringify(context).includes('未发布字段'));
  assert.equal(context.account.data.displayLabel,'海岳数字科技');assert.equal(context.notes.data.items[0].recordId,'note-1');
  assert.equal(context.truth.data.availability.status,'partial');assert.equal(context.truth.data.hasMoreBusinessFacts,true);
  const original=await f.reader.source({opportunityId:'opp-1',kind:'notes',recordId:'note-1'});
  assert.equal(original.content,f.data.notes['note-1'].content);assert.equal(original.origin,'note');
  assert.equal((await f.reader.source({opportunityId:'opp-1',kind:'activities',recordId:'activity-1'})).origin,'activity_summary');
  f.assertReadOnly();
});
test('根商机撤权先整体拒绝，不启动后续读取；客户端身份与URL不能注入',async()=>{
  const f=setup();f.overrides.set('/objects/opportunities/records/opp-1',403);
  await assert.rejects(f.reader.read({opportunityId:'opp-1'}));
  assert.equal(f.calls.length,1);
  for(const extra of [{member:'other'},{tenant:'other'},{url:'https://example.com'},{cursor:'opaque'}])await assert.rejects(f.reader.read({opportunityId:'opp-1',...extra}));
  f.assertReadOnly();
});
test('关联客户和可选资料独立鉴权，403、503与合法空页不混同',async()=>{
  const f=setup();f.overrides.set('/objects/accounts/records/account-1',403);f.overrides.set('/objects/notes',403);f.overrides.set('/objects/activities',503);
  const c=await f.reader.read({opportunityId:'opp-1'});
  assert.equal(c.account.status,'unavailable');assert.equal(c.notes.status,'unavailable');assert.equal(c.activities.status,'failed');
  assert(!JSON.stringify(c.account).includes('海岳'));assert.equal(c.truth.status,'ready');
  f.overrides.clear();f.data.pages.notes.items=[];
  const empty=await f.reader.read({opportunityId:'opp-1'});assert.equal(empty.notes.status,'ready');assert.deepEqual(empty.notes.data.items,[]);
});
test('客户关系没有明确发布、不可读或类型错误时，不猜测目标对象',async()=>{
  const f=setup();f.data.schemas.opportunities.fields.find(f=>f.fieldSlug==='account_id').recordReadable=false;
  const c=await f.reader.read({opportunityId:'opp-1'});assert.equal(c.account.reason,'not_linked');
  assert(!f.calls.some(c=>c.path.startsWith('/objects/accounts')));
  f.data.schemas.opportunities.fields.find(f=>f.fieldSlug==='account_id').recordReadable=true;
  f.data.records.opportunities['opp-1'].values.account_id=['account-1'];
  assert.equal((await f.reader.read({opportunityId:'opp-1'})).account.status,'failed');
});
test('同客户另一商机Note／Activity与伪造根身份均拒绝，原文不泄漏',async()=>{
  const f=setup();f.data.pages.notes.items[0].recordId='note-2';
  let c=await f.reader.read({opportunityId:'opp-1'});assert.equal(c.notes.status,'failed');assert(!JSON.stringify(c).includes('另一单折扣'));
  await assert.rejects(f.reader.source({opportunityId:'opp-1',kind:'notes',recordId:'note-2'}));
  f.data.activities['activity-1'].relatedRecords=[{objectSlug:'opportunities',recordId:'opp-2'}];
  c=await f.reader.read({opportunityId:'opp-1'});assert.equal(c.activities.status,'failed');
  f.data.records.opportunities['opp-1'].objectSlug='accounts';await assert.rejects(f.reader.read({opportunityId:'opp-1'}));
});
test('按Schema限定Query，游标透传且每次翻页重新核对根权限',async()=>{
  const f=setup();f.data.pages.notes.nextCursor='signed:page/2';
  const c=await f.reader.read({opportunityId:'opp-1'});assert.equal(c.notes.data.nextCursor,'signed:page/2');
  await f.reader.page({opportunityId:'opp-1',kind:'notes',cursor:c.notes.data.nextCursor});
  assert.equal(f.calls.filter(c=>c.path==='/objects/notes/records/query').at(-1).body.cursor,'signed:page/2');
  f.data.schemas.notes.fields.find(f=>f.fieldSlug==='opportunity_id').recordFilterOperators=[];
  const before=f.calls.filter(c=>c.path.endsWith('/query')).length;
  assert.equal((await f.reader.page({opportunityId:'opp-1',kind:'notes'})).reason,'unsupported');
  assert.equal(f.calls.filter(c=>c.path.endsWith('/query')).length,before);
  f.overrides.set('/objects/opportunities/records/opp-1',403);
  await assert.rejects(f.reader.page({opportunityId:'opp-1',kind:'notes',cursor:'signed:page/2'}));f.assertReadOnly();
});
test('事实错误身份、坏格式与error envelope不伪装成没有事实；刷新重读变化',async()=>{
  const f=setup();f.data.truth.record.recordId='opp-2';assert.equal((await f.reader.read({opportunityId:'opp-1'})).truth.status,'failed');
  f.data.truth.record.recordId='opp-1';f.data.truth.data.availability.status='unknown';assert.equal((await f.reader.read({opportunityId:'opp-1'})).truth.status,'failed');
  f.overrides.set('/objects/opportunities/records/opp-1/business-truth?factLimit=10',{record:{objectSlug:'opportunities',recordId:'opp-1'},error:{code:'permission_denied'}});
  assert.equal((await f.reader.read({opportunityId:'opp-1'})).truth.status,'unavailable');
  f.overrides.clear();f.data.truth.data.availability.status='unavailable';f.data.truth.data.availability.reasons=['no_snapshot'];
  assert.equal((await f.reader.read({opportunityId:'opp-1'})).truth.data.availability.status,'unavailable');
  f.data.notes['note-1'].content='新的沟通原文';assert.equal((await f.reader.source({opportunityId:'opp-1',kind:'notes',recordId:'note-1'})).content,'新的沟通原文');
});

test('客户公共沟通可继承，关联其他商机的客户沟通拒绝，分页自动接续且标明余量',async()=>{
 const f=setup();f.data.notes.shared={...f.data.notes['note-1'],id:{noteId:'shared'},relatedRecords:[{objectSlug:'accounts',recordId:'account-1'}],content:'客户公共背景'};
 assert.equal((await f.reader.source({opportunityId:'opp-1',kind:'notes',recordId:'shared'})).content,'客户公共背景');
 f.data.notes.shared.relatedRecords.push({objectSlug:'opportunities',recordId:'opp-2'});await assert.rejects(f.reader.source({opportunityId:'opp-1',kind:'notes',recordId:'shared'}));
 let page=0;f.overrides.set('/objects/notes/records/query',body=>{page++;return {items:page===1?f.data.pages.notes.items:[],nextCursor:page===1?'page-2':null};});
 const result=await f.reader.collect('opp-1','notes');assert.equal(page,2);assert.equal(result.items.length,1);assert.equal(result.hasMore,false);
});
