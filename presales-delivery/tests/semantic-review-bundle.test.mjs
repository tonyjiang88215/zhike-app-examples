import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {finishDelivery} from './helpers/preflight.mjs';

test('公共判断拒绝、不可用、调用中撤权或版本变化时，真实 Bundle 不交付候选或保存版本',async()=>{
 const mock=customerHttp(),original=globalThis.fetch;mock.globals();let during,choice='supported',status=200,calls=0;
 globalThis.fetch=async(input,options)=>{
  if(new URL(input).pathname==='/v1/systemone'){
   calls++;if(during)await during();
   return Response.json({request_id:'fixture-decision',probability_kind:'estimated_uncalibrated',answers:{support:{type:'choice',choice}}},{status});
  }
  return mock.fetch(input,options);
 };
 const fixture=await buildFixture();
 const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
 const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
 try{
  await invoke('start-presales',{opportunityId:'opp-1'});
  await invoke('provide-presales-material',{opportunityId:'opp-1',role:'company',title:'产品说明',text:'支持工时填报，版本与配置需核实。'});
  const stage=async()=>{
   const p=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1'})).context.join(''));
   const candidate={opportunityId:'opp-1',basis:p.basis,purpose:'customer',documents:[{kind:'initial',title:'试点讨论稿',content:'建议先讨论工时填报，版本与配置需核实。',sourceIds:p.sources.map(s=>s.id)}],questions:[]};
   return {candidate,staged:await tool('review-delivery',candidate)};
  };
  const before=await invoke('load','opp-1');
  for(const [verdict,httpStatus] of [['changed',200],['insufficient',200],['supported',503]]){
   choice=verdict;status=httpStatus;const {candidate,staged}=await stage();
   await assert.rejects(finishDelivery(tool,staged,candidate));
   assert.equal(await invoke('candidate','opp-1'),null);assert.deepEqual(await invoke('load','opp-1'),before);
  }
  choice='supported';status=200;
  const root='/objects/opportunities/records/opp-1';
  for(const effect of ['revoke','edit','source']){
   const {candidate,staged}=await stage();
   during=async()=>{
    if(effect==='revoke')mock.crm.overrides.set(root,403);
    if(effect==='edit')await invoke('begin-turn','opp-1');
    if(effect==='source')await invoke('provide-presales-material',{opportunityId:'opp-1',role:'customer',title:'最新资料',text:'新增资料仍待双方讨论。'});
   };
   await assert.rejects(finishDelivery(tool,staged,candidate));during=undefined;mock.crm.overrides.delete(root);
   assert.equal((await invoke('load','opp-1')).artifacts.length,0);
  }
  const {candidate,staged}=await stage();await finishDelivery(tool,staged,candidate);
  assert.equal((await invoke('candidate','opp-1')).documents[0].content,candidate.documents[0].content);
  assert.equal((await invoke('load','opp-1')).artifacts.length,0);assert.equal(calls,7);
 }finally{globalThis.fetch=original;await fixture.dispose();}
});

test('文档修改的公共判断期间候选变化时拒绝旧结果；最终提交和重复回执不重复调用',async()=>{
 const mock=customerHttp(),original=globalThis.fetch;mock.globals();let during,choice='supported',calls=0;
 globalThis.fetch=async(input,options)=>{
  if(new URL(input).pathname==='/v1/systemone'){
   calls++;if(during)await during();
   return Response.json({request_id:'fixture-decision',probability_kind:'estimated_uncalibrated',answers:{support:{type:'choice',choice}}});
  }
  return mock.fetch(input,options);
 };
 const fixture=await buildFixture();
 const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
 const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
 try{
  await invoke('start-presales',{opportunityId:'opp-1'});
  const state=await invoke('provide-presales-material',{opportunityId:'opp-1',role:'company',title:'产品说明',text:'支持工时填报，版本与配置需核实。'});
  const content='建议先讨论工时填报，版本与配置需核实。',candidate={opportunityId:'opp-1',basis:state.version,purpose:'customer',documents:[{kind:'initial',title:'讨论稿',content,sourceIds:state.sources.map(s=>s.id)}],questions:[]};
  const session=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:state.version,target:{type:'draft',kind:'initial'},candidate,request:{requestId:'semantic-edit',documentId:'draft-initial',scope:'selection',operation:'replace',format:'text',instruction:'改为进一步讨论，保留条件',content,context:content}});
  assert(!session.error,session.error);
  const packet=JSON.parse((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId})).context.join(''));
  const stage=async after=>JSON.parse((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,edits:[{before:'先讨论',after}]})).context.join(''));
  const first=await stage('进一步讨论');
  const input={opportunityId:'opp-1',editId:session.editId,proposalRevision:first.proposalRevision,checks:[{topic:'facts',note:'验证提交边界。',evidenceIds:[packet.references.find(r=>r.role==='customer').evidenceId]}],impacts:[],decisions:[]};
  choice='changed';assert.equal((await tool('submit-document-edit',input)).status,'needs_revision');
  assert((await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId})).error);
  choice='supported';let changed;
  during=async()=>{changed=await stage('继续讨论');};
  assert.equal((await tool('submit-document-edit',input)).status,'needs_revision');during=undefined;
  assert((await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId})).error);
  const current={...input,proposalRevision:changed.proposalRevision};
  const final=await tool('submit-document-edit',current);assert.equal(final.status,'submitted',final.message);assert(final.content.includes('继续讨论'));
  assert.deepEqual(await tool('submit-document-edit',current),final);assert.equal(calls,3);
  assert.deepEqual(await invoke('load','opp-1'),state);
 }finally{globalThis.fetch=original;await fixture.dispose();}
});
