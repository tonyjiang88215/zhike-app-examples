import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {guestRuntime} from './helpers/guest.mjs';
import {deliver} from './helpers/preflight.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=request=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[request]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-delivery-assistant/${key}`,input});
const input={opportunityId:'opp-1',operationId:'capture-bundle',startedAt:Date.now(),title:'首期试点沟通',text:'客户补充：本期10个项目、40人；上线日期待双方确认。'};

test('FIT-PD-001/003/006 S2：真实Note→App来源→读取工具→复核候选→采用→刷新',async()=>{
  const captured=await invoke({action:'customer-source',payload:input});assert.equal(captured.status,'saved');assert.equal(mock.receipts.size,1);
  const preparation=await tool('read-delivery',{opportunityId:'opp-1'});assert.equal(preparation.status,'ready',preparation.message);
  const context=JSON.parse(preparation.context.join('')),source=context.sources.find(s=>s.recordSource);
  assert.equal(source.text,input.text);assert.equal(context.businessContext.account.data.displayLabel,'海岳数字科技');assert.equal(context.businessContext.truth.data.availability.status,'partial');
  const candidate={opportunityId:'opp-1',basis:captured.state.version,purpose:'customer',documents:[{kind:'initial',title:'首期试点建议',content:'本期讨论10个项目、40人的试点，上线日期待双方确认。',sourceIds:[source.id]}],questions:[]};
  await deliver(tool,candidate);const pending=await invoke({action:'candidate',payload:'opp-1'});assert.equal(pending.documents[0].content,candidate.documents[0].content);
  const saved=await invoke({action:'save',payload:{opportunityId:'opp-1',basis:pending.basis,operationId:'adopt-source-bundle',command:{type:'adopt',candidate:pending}}});
  assert.equal(saved.artifacts[0].sourceIds[0],source.id);assert.equal(saved.commitment,null);assert.deepEqual(saved.requirements,[]);
  assert.deepEqual(await invoke({action:'load',payload:'opp-1'}),saved);
  const again=await invoke({action:'customer-source',payload:input});assert.equal(again.status,'saved');assert.equal(again.state.version,saved.version);assert.equal(mock.receipts.size,1);
});
test('S2真实工具：原文变更后旧候选拒绝，刷新来源保留稿件，内部消息不创建Note',async()=>{
  const before=await invoke({action:'load',payload:'opp-1'}),old=before.sources.find(s=>s.recordSource);mock.crm.data.notes[old.recordSource.recordId].content='客户最新补充：本期改为5个项目。';mock.crm.data.notes[old.recordSource.recordId].updatedAt=new Date(Date.now()+10).toISOString();
  const blocked=await tool('read-delivery',{opportunityId:'opp-1'});assert.equal(blocked.status,'unavailable');
  const ready=await invoke({action:'begin-turn',payload:'opp-1'});assert(ready.basis>before.version);
  const latest=await tool('read-delivery',{opportunityId:'opp-1'});assert.equal(latest.status,'ready');const data=JSON.parse(latest.context.join(''));assert.equal(data.sources.filter(s=>s.recordSource).length,1);assert.match(data.sources.find(s=>s.recordSource).text,/5个项目/);
  const current=await invoke({action:'load',payload:'opp-1'});assert.deepEqual(current.artifacts,before.artifacts);assert.equal(current.commitment,null);assert.equal(mock.receipts.size,1);
});
test('S2真实Guest：失败回执→重开恢复输入→原操作重试→资料原文，用于文书不重复Note',async()=>{
  const runtime=await guestRuntime();let tree=runtime.emptyTree();
  const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args})});
  const descend=node=>!node||node.props.hidden?[]:[node,...node.children.flatMap(id=>descend(tree.nodes[id]))],visible=()=>tree.roots.flatMap(id=>descend(tree.nodes[id])),label=id=>{const n=tree.nodes[id];return !n?'':n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
  const wait=async predicate=>{const end=Date.now()+8000;while(!predicate()){if(Date.now()>end)assert.fail('S2界面未到达预期状态：'+visible().filter(n=>['alert','status'].includes(n.props.role)).map(n=>label(n.id)).join('；'));await new Promise(r=>setTimeout(r,10));}};
  const click=async name=>{await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)===name&&!n.props.disabled));const n=visible().find(n=>n.type==='button'&&label(n.id)===name);await guest.dispatch('sources',n.props.onClick.callbackId,[],name);};
  const edit=async(name,value)=>{const field=visible().find(n=>n.type==='label'&&label(n.id)===name),control=field&&descend(field).find(n=>n.props.onChange);assert(control,`缺少输入${name}`);await guest.dispatch('sources',control.props.onChange.callbackId,[{target:{value}}],name);};
  guest.mount('sources','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});
  try{
    await click('资料');await wait(()=>visible().some(n=>n.type==='input'));
    await edit('资料名称','第二次客户沟通');await edit('资料正文','客户补充：历史凭证迁移不在本期。');
    mock.db.failUpload=true;await click('保存到商机笔记');await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)==='重试原资料保存'&&!n.props.disabled));assert.equal(mock.receipts.size,2);
    guest.unmount('sources');tree=runtime.emptyTree();guest.mount('sources','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});await click('资料');
    await wait(()=>visible().some(n=>n.type==='textarea'&&n.props.value==='客户补充：历史凭证迁移不在本期。'));
    mock.db.failUpload=false;await click('重试原资料保存');await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)==='保存到商机笔记')&&!visible().some(n=>n.type==='button'&&label(n.id)==='重试原资料保存'));assert.equal(mock.receipts.size,2);
    await click('刷新业务资料');await click('第二次客户沟通');await click('用于文书');await wait(()=>!visible().some(n=>n.props.disabled&&n.type==='button'&&label(n.id)==='用于文书'));
    assert.equal(mock.receipts.size,2);const after=await invoke({action:'load',payload:'opp-1'});assert.equal(after.requirements.length,0);assert.equal(after.artifacts.length,1);
    const chat=visible().find(n=>n.type==='ConversationRoot');assert(chat);await guest.dispatch('sources',chat.props.onPrepareTurn.callbackId,[{text:'请只精简第一段，这是内部改稿要求。',references:[]}],'internal-instruction');assert.equal(mock.receipts.size,2);
  }finally{guest.unmount('sources');mock.db.failUpload=false;}
});
