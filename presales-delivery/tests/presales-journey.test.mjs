import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {finishDelivery} from './helpers/preflight.mjs';
import {workbenchGuest} from './helpers/workbench-guest.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();
const reference={kind:'attachment',attachmentId:'journey-product',sha256:'a'.repeat(64),segmentOrdinal:1,quote:'我方产品提供项目管理、工时填报和项目经理审核能力。版本、许可和配置范围需核实。',method:'copied'};
// 平台上传、CRM与打印为明确替身；App来源、工作会话、领域、Guest、文件/CAS保持真实。
let renderPayload=null;const opened=[];
const job={jobId:'01M5VCZG8CHRQN0RE5SR1G2KPK',status:'succeeded',output:{documentRef:'01M5VCZG8CHRQN0RE5SR1G2KPK',fileName:'方案.pdf',pageCount:2,sizeBytes:1000,expiresAt:'2030-01-01T00:00:00Z'},error:null};
globalThis.fetch=async(input,options={})=>{
 const path=new URL(input).pathname.replace(/^\/v1/,'');
 if(path==='/input-evidence/resolve')return Response.json({fileName:'产品说明.docx',quote:reference.quote,location:{chunk:1},revisionId:'parse-journey-1',verification:'source_verified',sourceContext:{messageText:'这是我方产品说明，请用于本次方案。',segmentText:reference.quote,messageTruncated:false,segmentTruncated:false,sha256:'b'.repeat(64)}});
 if(path==='/document-renders'){renderPayload=JSON.parse(options.body);return Response.json(job);}
 if(path===`/document-jobs/${job.jobId}/source`)return Response.json({documentRef:job.jobId,files:renderPayload.source.files,sourceHash:'1'.repeat(64),pdfHash:'2'.repeat(64)});
 if(path===`/document-jobs/${job.jobId}`)return Response.json(job);
 return mock.fetch(input,options);
};
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
test('新售前主路径：选择商机、自动资料接续、公共文件候选、当前未保存稿进入复核并返回原文件',async()=>{
 const ui=await workbenchGuest(fixture,{});
 try{
  await ui.wait(()=>ui.button('查找商机'));await ui.field('商机关键词','项目经营');await ui.click('查找商机');await ui.click('项目经营一期（模拟）');
  await ui.wait(()=>ui.find('ArtifactWorkspace')&&ui.find('ConversationComposer'));
  await ui.dispatch(ui.find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'test-chat',readOnly:false}]);
  const composer=ui.find('ConversationComposer').id,importInput={opportunityId:'opp-1',conversationId:'test-chat',messageId:'journey-message',reference,role:'company'};
  const inspected=await tool('use-input-document',importInput);assert.equal(inspected.status,'inspected',inspected.message);
  const imported=await tool('use-input-document',{...importInput,action:'save',contextHash:inspected.contextHash});assert.equal(imported.status,'saved',imported.message);await ui.event('use-input-document',imported);
  await ui.click('本次资料');await ui.wait(()=>ui.visible().some(n=>n.type==='pre'&&ui.label(n.id)===reference.quote));await ui.click('返回方案');assert.equal(ui.find('ConversationComposer').id,composer);
  await ui.dispatch(ui.find('ConversationRoot'),'onPrepareTurn',[{text:'起草方案。',references:[]}]);
  const p=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1'})).context.join(''));
  const draft={kind:'initial',title:'项目试点方案',content:'## 试点目标\n\n建议讨论工时填报与经理审核，具体日期尚未确定。',sourceIds:[p.sources.find(s=>s.kind==='customer').id,p.sources.find(s=>s.inputReference).id]};
  const staged=await tool('review-delivery',{opportunityId:'opp-1',basis:p.basis,purpose:'customer',documents:[draft],questions:[]});await ui.event('suggest-delivery',await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:p.basis}));
  await ui.wait(()=>ui.find('ArtifactWorkspace').props.initialDraft);
  let host=ui.find('ArtifactWorkspace');const target=host.props.initialDraft.target,working=host.props.initialDraft.value+'\n\n顾问补充：日期待确认。';
  await ui.dispatch(host,'onChange',[{target,value:working}]);await ui.wait(()=>!ui.find('ArtifactWorkspace').props.initialDraft);
  host=ui.find('ArtifactWorkspace');await ui.dispatch(host,'onAddToConversation',[{target,document:{documentId:target.fileId,requestId:'public-file-edit',scope:'document',format:'markdown',operation:'replace',content:working,context:working,instruction:'精简顾问补充，不增加承诺。',label:'当前方案',status:'working'}}]);
  const ref=ui.commands.at(-1).input.payload;
  const prepared=await ui.dispatch(ui.find('ConversationRoot'),'onPrepareTurn',[{text:'把顾问补充改为“日期仍待确认。”',references:[ref]}]);
  assert.equal(prepared.context.request.requestId,'public-file-edit');assert.equal(prepared.context.request.context,undefined);
  const identity={conversationId:'test-chat',turnId:'edit-turn',executionId:'edit-exec'};await ui.dispatch(ui.find('ConversationRoot'),'onTurnStarted',[{...identity,eventId:'edit-start'}]);
  const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId}),packet=JSON.parse(read.context.join(''));assert.equal(packet.content,working,'复核读取当前未保存稿');
  const review=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId,content:working.replace('顾问补充：日期待确认。','日期仍待确认。')});assert.equal(review.status,'reviewing',review.message);
  const checked=JSON.parse(review.context.join('')),evidence=packet.references.find(row=>row.role==='customer');
  const result=await tool('submit-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId,proposalRevision:1,checks:[{topic:'facts',note:'仅精简日期待定表达。',evidenceIds:[evidence.evidenceId]}],impacts:[],decisions:[]});assert.equal(result.status,'submitted',result.message);
  await ui.event('submit-document-edit',result,identity);await ui.wait(()=>ui.find('ArtifactWorkspace').props.aiResponse?.response.requestId==='public-file-edit');
  assert.equal(ui.find('ArtifactWorkspace').props.aiResponse.target.fileId,target.fileId);assert.equal((await invoke('load','opp-1')).artifacts.length,0,'公共工作稿不会暗存为旧业务版本');
  const head=await invoke('artifact-workspace-open','opp-1');assert(!head.entries[0].content.includes('顾问补充'),'复核和候选尚未采用/保存');
  mock.crm.overrides.set('/objects/opportunities/records/opp-1',403);const denied=await invoke('artifact-workspace-open','opp-1');assert(denied.error);assert(!JSON.stringify(denied).includes(reference.quote));
 }finally{ui.dispose();}
});
