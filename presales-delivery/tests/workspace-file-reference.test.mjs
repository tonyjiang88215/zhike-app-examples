import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {workbenchGuest} from './helpers/workbench-guest.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});

test('目录文件→Guest加入引用→发送前冻结；只读问题不误入修订或新稿',async()=>{
 await invoke('start-presales',{opportunityId:'opp-1'});
 const ui=await workbenchGuest(fixture);
 try{
  await ui.wait(()=>ui.find('ArtifactWorkspace'));
  const workspace=await invoke('artifact-workspace-open','opp-1'),path=`/artifact-workspaces/${workspace.workspaceId}`;
  const response=await mock.fetch('https://api-clm.77hub.com/v1'+path,{method:'PATCH',headers:{authorization:'Bearer fixture-member','if-match':'"1"'},body:JSON.stringify({operationId:'reference-fixture',changes:[{operation:'write',path:'notes/讨论.md',kind:'document',content:'预算暂估50万元，待确认。'}]})});
  const saved=await response.json(),file=saved.entries[0],target={workspaceId:saved.workspaceId,workspaceRevision:saved.revision,fileId:file.fileId,fileRevision:file.revision};
  const before=await invoke('load','opp-1');
  await ui.dispatch(ui.find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'file-chat',readOnly:false}]);
  await ui.dispatch(ui.find('ArtifactWorkspace'),'onAddFileToConversation',[target]);
  const command=ui.commands.at(-1);assert.equal(command.operation,'conversation');assert.equal(command.input.operation,'addReference');
  const ref=command.input.payload;assert.deepEqual(ref.value,{target});assert.equal(ref.type,'artifact_file');assert.equal(ref.label,'notes/讨论.md');
  assert(!ui.commands.some(c=>c.input.operation==='send'),'加入引用不会自动发送');
  const prepared=await ui.dispatch(ui.find('ConversationRoot'),'onPrepareTurn',[{text:'预算是否已经确认？只读回答。',references:[ref]}]);
  assert.equal(prepared.context.intent,'workspace-file-discussion');assert.deepEqual(prepared.references[0].value,{target});assert.equal(prepared.references[0].revision,target.fileRevision);
  assert.deepEqual(await invoke('load','opp-1'),before);assert.deepEqual(await invoke('artifact-workspace-open','opp-1'),saved);
  await assert.rejects(invoke('prepare-workspace-file-references',{opportunityId:'opp-2',references:[ref]}),/不属于当前可读取业务/);
  assert((await invoke('prepare-workspace-file-references',{opportunityId:'opp-1',references:[{...ref,value:{target:{...target,fileRevision:'forged'}}}]})).error);
  assert((await invoke('prepare-workspace-file-references',{opportunityId:'opp-1',references:[{...ref,value:{target,attachmentId:'forged'}}]})).error);
  await ui.dispatch(ui.find('ArtifactWorkspace'),'onAddToConversation',[{target,document:{documentId:file.fileId,requestId:'mixed-reference',scope:'selection',format:'text',content:'预算暂估50万元',context:file.content,instruction:'保留待确认条件',label:'预算表述',status:'working'}}]);
  const annotation=ui.commands.at(-1).input.payload;
  const mixed=await ui.dispatch(ui.find('ConversationRoot'),'onPrepareTurn',[{text:'结合引用文件解释这一句，不扩大修改范围。',references:[ref,annotation]}]);
  assert.equal(mixed.context.entry,'conversation');assert.deepEqual(mixed.references.map(r=>r.id),[ref.id,annotation.id]);
  assert.equal(mixed.context.request.scope,'selection');assert.equal(mixed.context.request.documentId,file.fileId);assert.equal(mixed.references[1].value.text,'预算暂估50万元');assert.deepEqual(mixed.references[0].value,{target});

 }finally{ui.dispose();}
});
