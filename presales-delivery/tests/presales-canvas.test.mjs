import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {finishDelivery} from './helpers/preflight.mjs';
import {workbenchGuest} from './helpers/workbench-guest.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
async function candidate(){const p=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1'})).context.join('')),customer=p.sourceFragments.find(f=>f.role==='customer'),product=p.sourceFragments.find(f=>f.role==='official');const staged=await tool('review-delivery',{opportunityId:'opp-1',basis:p.basis,purpose:'customer',documents:[{kind:'initial',title:'试点方案',content:`## 客户背景\n\n{{source:${customer.fragmentId}}}\n\n## 产品依据\n\n{{source:${product.fragmentId}}}`,recommendation:'建议围绕填报与审核讨论。'}],questions:[]});return {basis:p.basis,result:await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:p.basis})};}
test('新主界面：会话稳定，候选交给公共Host审阅，新稿直接编辑，明确保存正文',async()=>{
 await invoke('start-presales',{opportunityId:'opp-1'});
 const ui=await workbenchGuest(fixture);
 try{
  await ui.wait(()=>ui.find('ArtifactWorkspace')&&ui.find('ConversationComposer'));
  let composer=ui.find('ConversationComposer').id,root=ui.find('ConversationRoot').id;
  assert.equal(ui.find('ConversationComposer').props.submitLabel,'开始起草');assert.equal(ui.commands.length,0);
  await ui.dispatch(ui.find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'test-chat',readOnly:false}]);
  await ui.click('本次资料');await ui.field('文档名称','产品资料');await ui.field('文档正文','我方产品支持项目管理、工时填报与项目经理审核。');await ui.click('保存资料供方案使用');await ui.click('返回方案');
  assert.equal(ui.find('ConversationComposer').id,composer);assert.equal(ui.find('ConversationRoot').id,root);
  await ui.dispatch(ui.find('ConversationRoot'),'onPrepareTurn',[{text:'请准备售前方案。',references:[]}]);
  const staged=await candidate();await ui.event('suggest-delivery',staged.result);
  await ui.wait(()=>ui.find('ArtifactWorkspace')?.props.initialDraft);
  let host=ui.find('ArtifactWorkspace');const {initialDraft}=host.props;
  ui.remount();await ui.wait(()=>ui.find('ArtifactWorkspace')&&ui.find('ConversationComposer'));await ui.click('取回待审阅成果');await ui.wait(()=>ui.find('ArtifactWorkspace')?.props.initialDraft);host=ui.find('ArtifactWorkspace');composer=ui.find('ConversationComposer').id;
  assert.equal(host.props.initialDraft.target.fileId,initialDraft.target.fileId,'页面重开取回同一候选，不创建重复新文件');
  assert.equal(initialDraft.target.workspaceId,host.props.workspaceId);assert(initialDraft.value.includes('产品依据'));assert.equal(host.props.aiRequest,undefined,'新起稿不走修订请求');assert.equal(host.props.aiResponse,undefined);
  const head=await invoke('artifact-workspace-open','opp-1');assert.equal(head.entries.length,1);
  assert(!head.entries[0].content.includes('产品依据'),'候选全文尚未持久化');assert.equal((await invoke('load','opp-1')).artifacts.length,0);
  await ui.dispatch(host,'onChange',[{target:initialDraft.target,value:initialDraft.value}]);await ui.wait(()=>!ui.find('ArtifactWorkspace').props.initialDraft);
  const response=await mock.fetch(`https://api-clm.77hub.com/v1/artifact-workspaces/${head.workspaceId}`,{method:'PATCH',headers:{authorization:'Bearer fixture-member','if-match':`"${head.revision}"`},body:JSON.stringify({operationId:'host-save',changes:[{operation:'write',fileId:initialDraft.target.fileId,path:head.entries[0].path,kind:'document',content:initialDraft.value}]})});const saved=await response.json();assert.equal(response.status,200);
  await ui.dispatch(ui.find('ArtifactWorkspace'),'onSaved',[{workspaceId:head.workspaceId,revision:saved.revision}]);await ui.wait(()=>ui.find('ArtifactWorkspace').props.revision===saved.revision);
  assert.equal(ui.find('ConversationComposer').id,composer);assert.equal((await invoke('load','opp-1')).artifacts.length,0,'公共文件保存不改写旧业务JSON');
  ui.remount();await ui.wait(()=>ui.find('ArtifactWorkspace'));assert.equal((await invoke('artifact-workspace-open','opp-1')).entries[0].content,initialDraft.value);
 }finally{ui.dispose();}
});
test('旧方案入口：手工编辑保存、历史只读和 Mermaid 原文继续可用',async()=>{
 const staged=await candidate(),pending=await invoke('candidate','opp-1');await invoke('save',{opportunityId:'opp-1',basis:staged.basis,operationId:'legacy-seed',command:{type:'adopt',candidate:pending}});
 const before=await invoke('load','opp-1'),ui=await workbenchGuest(fixture);
 try{
  await ui.wait(()=>ui.find('ArtifactWorkspace'));assert(!ui.find('DocumentEditor'),'默认仅挂载公共工作区');await ui.click('旧方案与 PDF');await ui.wait(()=>ui.find('DocumentEditor')&&!ui.find('DocumentEditor').props.disabled);
  const editor=ui.find('DocumentEditor'),value=editor.props.value+'\n\n顾问补充：日期待确认。\n\n```mermaid\nflowchart LR\n A-->B\n```';
  await ui.dispatch(editor,'onChange',[{documentId:editor.props.documentId,value,origin:'user'}]);await ui.click('保存版本');await ui.wait(()=>ui.visible().some(n=>n.type==='TextValue'&&n.props.text===`已保存第 ${before.artifacts.length+1} 版`));
  const saved=await invoke('load','opp-1');assert.equal(saved.artifacts.at(-1).content,value);assert.equal(saved.artifacts.at(-2).content,before.artifacts.at(-1).content);
  await ui.click('方案版本');const oldest=ui.visible().find(n=>n.type==='button'&&ui.label(n.id).startsWith('第 1 版'));await ui.dispatch(oldest,'onClick');await ui.wait(()=>ui.button('导出第 1 版 PDF'));assert(!ui.button('保存版本'),'历史版本没有写入入口');
  await ui.click('返回当前方案');await ui.wait(()=>ui.visible().some(n=>n.type==='DocumentEditor'&&n.props.value===value));
  await ui.click('返回产物工作区');await ui.wait(()=>ui.find('ArtifactWorkspace'));assert(ui.find('ConversationComposer'));
 }finally{ui.dispose();}
});

test('公共PDF状态跨定时轮询仍由页面owner执行，完成后打开目录PDF页签',async()=>{
 const head=await invoke('artifact-workspace-open','opp-1'),file=head.entries[0],target={workspaceId:head.workspaceId,workspaceRevision:head.revision,fileId:file.fileId,fileRevision:file.revision};let polls=0;const owners=[];
 const ui=await workbenchGuest(fixture,{opportunityId:'opp-1'},{invokeServerFunction:(entryKey,args,owner)=>{
  const action=args[0]?.action;
  if(action==='artifact-pdf-create')return {job:{status:'queued',error:null},workspace:null,fileId:null};
  if(action==='artifact-pdf-status'){owners.push(owner);polls++;return {job:{status:polls<2?'queued':'succeeded',error:null},workspace:polls<2?null:head,fileId:polls<2?null:'result-pdf'};}
  return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args});
 }});
 try{
  await ui.wait(()=>ui.find('ArtifactWorkspace'));await ui.dispatch(ui.find('ArtifactWorkspace'),'onExport',[target]);
  await ui.wait(()=>ui.find('ArtifactWorkspace').props.openFileId==='result-pdf');assert.equal(polls,2);assert(owners.every(owner=>owner?.kind==='view'),'每轮服务调用都必须保留页面执行上下文');
 }finally{ui.dispose();}
});

test('独立图表复用原文档复核工具，返回原文件的纯Mermaid源码且不修改旧业务',async()=>{
 const before=await invoke('load','opp-1'),root=await invoke('artifact-workspace-open','opp-1'),source='flowchart LR\n A[范围待确认]-->B[试点讨论]';
 const response=await mock.fetch(`https://api-clm.77hub.com/v1/artifact-workspaces/${root.workspaceId}`,{method:'PATCH',headers:{authorization:'Bearer fixture-member','if-match':`"${root.revision}"`},body:JSON.stringify({operationId:'diagram-source',changes:[{operation:'write',path:'独立图表.mmd',kind:'diagram',content:source}]})});const head=await response.json(),file=head.entries.find(row=>row.path==='独立图表.mmd');assert.equal(response.status,200);
 const session=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:before.version,target:{type:'workspace',workspaceId:head.workspaceId,workspaceRevision:head.revision,fileId:file.fileId,fileRevision:file.revision},request:{documentId:file.fileId,requestId:'diagram-edit',scope:'document',format:'markdown',operation:'replace',content:source,context:source,instruction:'把试点讨论改为试点沟通，其他不变。'}});assert.equal(session.fileKind,'diagram',session.error);
 const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId}),packet=JSON.parse(read.context.join(''));assert.equal(packet.fileKind,'diagram');assert.equal(packet.content,source);
 const after=source.replace('试点讨论','试点沟通'),review=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'```mermaid\n'+after+'\n```'});assert.equal(review.status,'reviewing',review.message);
 const result=await tool('submit-document-edit',{opportunityId:'opp-1',editId:session.editId,proposalRevision:1,checks:[{topic:'facts',note:'仅修改图表标签，不增加事实。',evidenceIds:[packet.references.find(row=>row.role==='customer').evidenceId]}],impacts:[],decisions:[]});assert.equal(result.status,'submitted',result.message);assert.equal(result.content,after);assert.deepEqual(await invoke('load','opp-1'),before);
 const untouched=await invoke('artifact-workspace-open','opp-1');assert.equal(untouched.entries.find(row=>row.fileId===file.fileId).content,source,'工具候选未保存前不覆盖图表文件');
});
