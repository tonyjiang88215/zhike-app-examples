import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {httpPlatform} from './helpers/http-platform.mjs';
import {guestRuntime} from './helpers/guest.mjs';
import {domain} from './helpers/domain.mjs';
const {evidenceCatalog}=await domain('document-edit-evidence');
const mock=httpPlatform(),original=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,...(payload===undefined?{}:{payload})}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-delivery-assistant/${key}`,input});
const stage=async(input)=>{
 const read=await tool('review-document-edit',{opportunityId:input.opportunityId,editId:input.editId}),packet=JSON.parse(read.context.join(''));
 if(packet.editMode==='edits'&&input.content!==undefined){const {content,...identity}=input;return tool('review-document-edit',{...identity,edits:content===packet.content?[]:[{before:packet.content,after:content}]});}
 return tool('review-document-edit',input);
};
let sequence=0;
test('长文编辑会话只返回引用元数据，完整正文保存在原编辑会话',async()=>{
 const state=await setup(),input=request(state),body='# 长文（模拟）\n\n'+('本期仅包括客户、联系人和商机协同，培训日期待双方确认。\n\n'.repeat(220));
 input.request={...input.request,scope:'document',format:'markdown',content:body,context:body,anchors:[{id:'long-body',text:body}]};
 const session=await invoke('begin-document-edit',input);
 assert.equal(session.mode,'document-edit');assert.equal(session.request.content,undefined);assert.equal(session.request.context,undefined);assert.equal(session.request.anchors,undefined);
 assert(Buffer.byteLength(JSON.stringify({context:session,references:[]}))<32768);
 const loaded=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId});
 assert.equal(JSON.parse(loaded.context.join('')).content,body);
 assert.deepEqual(await invoke('load','opp-1'),state);
});
async function setup(){mock.db.denied.clear();const state=await invoke('save',{opportunityId:'opp-1',basis:0,operationId:'edit-practice',command:{type:'practice'}});return state.error?await invoke('load','opp-1'):state;}
function request(state,overrides={}) {return {opportunityId:state.opportunityId,basis:state.version,target:{type:'draft',kind:'initial'},candidate:{opportunityId:state.opportunityId,basis:state.version,purpose:'customer',documents:[{kind:'initial',title:'初步建议（模拟）',content:'# 初步建议（模拟）\n\n顾问尚未保存的校订。',sourceIds:[state.sources.find(s=>s.kind==='simulated').id]}],questions:[]},request:{requestId:`request-${++sequence}`,documentId:'draft-initial',scope:'selection',format:'text',instruction:'更简洁',content:'顾问尚未保存的校订。',context:'# 初步建议（模拟）\n\n顾问尚未保存的校订。'},...overrides};}
function reviewInput(state,session,content){const source=evidenceCatalog(state).find(s=>s.role==='customer');return {opportunityId:state.opportunityId,editId:session.editId,proposalRevision:1,content,checks:['facts','commitments','completion','consistency'].map(topic=>({topic,note:'已对照本轮客户来源，不新增承诺或完成声明。',evidenceIds:[source.evidenceId]})),impacts:[],decisions:[]};}
test('候选复核重新呈现冻结目标和已读客户边界，不把旧稿或产品方法当作客户工作',async()=>{
 const state=await setup(),input=request(state),session=await invoke('begin-document-edit',input);
 const loaded=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId});
 const seen=JSON.parse(loaded.context.join('')).references.filter(r=>r.role==='customer');
 const staged=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId,edits:[{before:input.request.content,after:'顾问校订。'}]});
 const packet=JSON.parse(staged.context.join(''));
 assert.equal(packet.editorial.instruction,input.request.instruction);
 assert.equal(packet.editorial.operation,'replace');
 assert.deepEqual(packet.length,{originalCharacters:input.request.content.length,candidateCharacters:'顾问校订。'.length,difference:'顾问校订。'.length-input.request.content.length});
 assert(packet.editorial.customerBasis.length>0);
 for(const row of packet.editorial.customerBasis){assert.equal(row.role,'customer');assert.deepEqual(row,seen.find(r=>r.evidenceId===row.evidenceId));}
 assert.deepEqual(await invoke('load','opp-1'),state);
});
test('补写的无据客户任务在暂存与最终提交均拦截，AI修正后沿原路径交付',async()=>{
 const state=await setup(),input=request(state);
 input.request={...input.request,scope:'blocks',format:'markdown',operation:'insertBelow',instruction:'补一段配合建议，不增加客户任务。'};
 let session=await invoke('begin-document-edit',input);
 await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId});
 const refused=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId,content:'建议提供典型业务场景样例，用于配置参考。'});
 assert.equal(refused.status,'needs_revision');assert.equal(refused.issues[0].code,'unsupported_customer_action');
 const safe='具体协作沿用现有安排。';
 assert.equal((await stage({opportunityId:state.opportunityId,editId:session.editId,content:safe})).status,'reviewing');
 assert.equal((await tool('submit-document-edit',reviewInput(state,session,safe))).status,'submitted');
 session=await invoke('begin-document-edit',input);
 await stage({opportunityId:state.opportunityId,editId:session.editId,content:safe});
 const bypass=await tool('submit-document-edit',reviewInput(state,session,'培训前请整理常用客户与商机场景，作为练习参考。'));
 assert.equal(bypass.status,'needs_revision');assert.equal(bypass.issues[0].code,'proposal_mismatch');
 assert((await invoke('document-edit-report',{opportunityId:state.opportunityId,editId:session.editId})).error);
 assert.deepEqual(await invoke('load','opp-1'),state);
});
test('真实 Server Bundle：未保存稿→生成→复核→编辑器候选，未采用不写正式数据',async()=>{
 const state=await setup(),input=request(state),session=await invoke('begin-document-edit',input);
 assert.equal(session.mode,'document-edit');assert.equal(session.request.content,undefined);assert.equal(session.request.context,undefined);
 const first=await stage({opportunityId:state.opportunityId,editId:session.editId,content:'顾问校订。'});assert.equal(first.status,'reviewing');
 const rejected=await tool('submit-document-edit',reviewInput(state,session,'保留顾问校订。'));assert.equal(rejected.status,'needs_revision');assert.equal(rejected.issues[0].code,'proposal_mismatch');
 const result=await tool('submit-document-edit',reviewInput(state,session,'顾问校订。'));assert.equal(result.status,'submitted');assert.equal(result.content,'顾问校订。');assert.equal(result.requestId,input.request.requestId);
 assert.deepEqual(await invoke('load','opp-1'),state);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId});assert.equal(report.checks.length,4);
});
test('编号引用自动回填原文；可只提交实际检查，重复错误停止且不覆盖已有有效结果',async()=>{
 const state=await setup(),session=await invoke('begin-document-edit',request(state));
 const unread=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'提前写稿'});assert.equal(unread.status,'needs_revision');
 await stage({opportunityId:'opp-1',editId:session.editId,content:'更简洁的建议。'});
 const value=reviewInput(state,session,'更简洁的建议。');value.checks=value.checks.slice(0,1);value.impacts=[];
 const valid=await tool('submit-document-edit',value);assert.equal(valid.status,'submitted',valid.message);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId});assert.equal(report.checks.length,1);assert.equal(report.impacts.length,0);
 assert.equal(report.checks[0].evidence[0].quote,evidenceCatalog(state).find(r=>r.role==='customer').text);
 const next=await invoke('begin-document-edit',request(state));await stage({opportunityId:'opp-1',editId:next.editId,content:'另一个候选。'});
 const wrong=reviewInput(state,next,'另一个候选。');wrong.checks[0].evidenceIds=['forged'];
 const first=await tool('submit-document-edit',wrong);assert.equal(first.status,'needs_revision');assert.equal(first.issues[0].field,'checks.0.evidenceIds');assert(first.issues[0].availableEvidenceIds.length);
 assert.equal((await tool('submit-document-edit',wrong)).status,'blocked');
 assert.equal((await tool('submit-document-edit',reviewInput(state,next,'伪装修好'))).status,'blocked');
 assert.deepEqual(await invoke('load','opp-1'),state);
});
test('首次读取任一部分都附带真实目标与客户依据，不把读取方式变成流程陷阱',async()=>{
 const state=await setup(),input=request(state),session=await invoke('begin-document-edit',input);
 const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,readPart:'context'});
 assert.equal(read.status,'reading',read.message);const packet=JSON.parse(read.context.join(''));
 assert.equal(packet.request.scope,'selection');assert.equal(packet.content,input.request.content);assert.equal(packet.originalContent,input.request.context);
 assert(packet.references.length);assert(packet.references.every(r=>r.role==='customer'));
 assert.equal((await stage({opportunityId:'opp-1',editId:session.editId,content:'简洁建议。'})).status,'reviewing');
});
test('无内部复核、错误引文、换文书、业务变化、取消、撤权均不交付旧结果',async()=>{
 const state=await setup();let session=await invoke('begin-document-edit',request(state));
 assert.equal((await tool('submit-document-edit',reviewInput(state,session,'新文字'))).status,'needs_revision');
 await stage({opportunityId:'opp-1',editId:session.editId,content:'新文字'});
 const wrong=reviewInput(state,session,'新文字');wrong.checks[0].evidenceIds=['not-read'];assert.equal((await tool('submit-document-edit',wrong)).status,'needs_revision');
 const replaced=await invoke('begin-document-edit',request(state));assert.notEqual(session.editId,replaced.editId);assert.equal((await tool('submit-document-edit',reviewInput(state,session,'旧文字'))).status,'blocked');
 session=replaced;await invoke('cancel-document-edit',{opportunityId:'opp-1',editId:session.editId});assert.equal((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'已取消'})).status,'blocked');
 session=await invoke('begin-document-edit',request(state));mock.db.member='other';mock.globals();assert.equal((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'串成员'})).status,'blocked');mock.db.member='sales';mock.globals();mock.db.denied.add('opp-1');assert.equal((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'越权'})).status,'blocked');mock.db.denied.clear();
 await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'change-after-start',command:{type:'source',source:{id:'later',title:'新资料',kind:'simulated',text:'新增客户事实。'}}});assert.equal((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:'过期'})).status,'blocked');
});
test('FIT-DOC-05：真实 Guest 编辑请求→同一会话→复核结果回传；候选前不保存，采用一次保存',async()=>{
 const state=await setup(),candidate=request(state).candidate,runtime=await guestRuntime();let tree=runtime.emptyTree(),sent;
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'销售顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),invokeHost:async(operation,input)=>{assert.equal(operation,'conversation');assert.equal(input.operation,'send');sent=input.payload;return null;}});
 const label=id=>{const n=tree.nodes[id];return n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
 const find=(type)=>Object.values(tree.nodes).find(n=>n.type===type);
 const wait=async predicate=>{const end=Date.now()+5000;while(!predicate()){assert(Date.now()<end,'未呈现预期编辑状态');await new Promise(r=>setTimeout(r,10));}};
 const dispatch=(node,key,args=[])=>guest.dispatch('editor-view',node.props[key].callbackId,args,`ui-${++sequence}`);
 const click=async name=>{const button=Object.values(tree.nodes).find(n=>n.type==='button'&&label(n.id)===name);assert(button,name);return dispatch(button,'onClick');};
 guest.mount('editor-view','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});
 try{
  await wait(()=>find('ConversationRoot'));let root=find('ConversationRoot');
  await dispatch(root,'onState',[{canSend:true,status:'idle',conversationId:'chat-edit',readOnly:false}]);
  // 从真实 App 的既有候选入口载入；模型替身只替代外部生成，不替代业务、SDK 或 Guest。
  await invoke('begin-turn','opp-1');
  const initial=await tool('review-delivery',candidate);assert.equal(initial.status,'reviewing',initial.message);
  await tool('suggest-delivery',{opportunityId:'opp-1',basis:state.version,reviewId:initial.reviewId,corrections:[],checks:['facts','commitments','completion','consistency'].map(topic=>({topic,note:'测试整包送审管道。',evidence:[{sourceId:state.sources.find(s=>s.kind==='simulated').id,quote:state.sources.find(s=>s.kind==='simulated').text.slice(0,60)}]})),impacts:[],decisions:[]});
  await dispatch(root,'onToolCall',[{eventId:'initial',conversationId:'chat-edit',turnId:'initial',executionId:'initial',toolCallId:'initial',tool:{kind:'app',key:'suggest-delivery',name:'送审'},phase:'succeeded',result:{status:'submitted'}}]);
  await wait(()=>Object.values(tree.nodes).some(n=>n.props['aria-label']==='本次材料候选'));await click('编辑与 AI 修改');await wait(()=>find('DocumentEditor'));
  let editor=find('DocumentEditor');const local='# 初步建议（模拟）\n\n顾问新增事实校订。';
  await dispatch(editor,'onChange',[{documentId:editor.props.documentId,value:local,origin:'user'}]);
  const req={requestId:'ui-edit-1',documentId:editor.props.documentId,scope:'selection',format:'text',instruction:'保留事实，更简洁',content:'顾问新增事实校订。',context:local};
  await dispatch(editor,'onAIRequest',[req]);assert.equal(sent.text,req.instruction);
  root=find('ConversationRoot');const prepared=await dispatch(root,'onPrepareTurn',[{text:sent.text,references:[]}]);assert.equal(prepared.context.mode,'document-edit');assert.equal(prepared.context.request.context,undefined);
  const identity={eventId:'inline-start',conversationId:'chat-edit',turnId:'inline',executionId:'execution-inline'};await dispatch(root,'onTurnStarted',[identity]);
  await stage({opportunityId:'opp-1',editId:prepared.context.editId,content:'顾问事实校订。'});
  const result=await tool('submit-document-edit',reviewInput(state,prepared.context,'顾问事实校订。'));
  const event={...identity,eventId:'result',toolCallId:'inline-submit',tool:{kind:'app',key:'submit-document-edit',name:'返回修改'},phase:'succeeded',result};
  await dispatch(root,'onToolCall',[{...event,executionId:'old-execution'}]);assert.equal(find('DocumentEditor').props.aiResponse,undefined);
  await dispatch(root,'onToolCall',[event]);await wait(()=>find('DocumentEditor').props.aiResponse?.content==='顾问事实校订。');
  assert.equal(find('DocumentEditor').props.value,local);assert.deepEqual(await invoke('load','opp-1'),state);
  await dispatch(root,'onTurnFinished',[{...identity,status:'completed'}]);
  editor=find('DocumentEditor');const adopted=local.replace(req.content,result.content);await dispatch(editor,'onChange',[{documentId:req.documentId,value:adopted,origin:'ai'}]);
  // 同一真实 App/Guest 在工作稿上仅核对，批注回传不能要求再采用或篡改正文。
  const checkRequest={...req,requestId:'ui-review-1',instruction:'核对当前表述',operation:'review',content:result.content,context:adopted,anchors:[{id:'anchor-current',text:result.content}]};
  await dispatch(find('DocumentEditor'),'onAIRequest',[checkRequest]);
  const checkPrepared=await dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:checkRequest.instruction,references:[]}]);
  const checkIdentity={...identity,eventId:'review-start',turnId:'review-turn',executionId:'review-execution'};
  await dispatch(find('ConversationRoot'),'onTurnStarted',[checkIdentity]);
  await stage({opportunityId:'opp-1',editId:checkPrepared.context.editId,content:checkRequest.content});
  const checkInput=reviewInput(state,checkPrepared.context,checkRequest.content),source=state.sources.find(s=>s.kind==='simulated');
  checkInput.decisions=[{anchorId:'anchor-current',question:'培训时间是否已确认？',evidenceIds:[evidenceCatalog(state).find(s=>s.role==='customer').evidenceId]}];
  const checked=await tool('submit-document-edit',checkInput);assert.equal(checked.status,'submitted',checked.message);
  await dispatch(find('ConversationRoot'),'onToolCall',[{...event,...checkIdentity,eventId:'review-result',result:checked}]);
  await wait(()=>find('DocumentEditor').props.aiResponse?.requestId===checkRequest.requestId);
  assert.equal(find('DocumentEditor').props.aiResponse.content,undefined);assert.equal(find('DocumentEditor').props.aiResponse.comments[0].anchorId,'anchor-current');
  assert.equal(find('DocumentEditor').props.value,adopted);assert.deepEqual(await invoke('load','opp-1'),state);
  await dispatch(find('ConversationRoot'),'onTurnFinished',[{...checkIdentity,status:'completed'}]);
  await click('采用并保存材料');await wait(()=>Object.values(tree.nodes).some(n=>n.type==='TextValue'&&String(n.props.text).includes(`已保存第 ${state.version+1} 版`)));
  const saved=await invoke('load','opp-1');assert.equal(saved.version,state.version+1);assert(saved.artifacts.at(-1).content.includes('顾问事实校订。'));assert.equal(saved.commitment,null);assert.equal(saved.acceptance,null);assert.equal(saved.serviceHandover,null);
 }finally{guest.unmount('editor-view');}
});
test('FIT-DOC-06：原位核对输出经来源校验的批注，不能借核对改稿、伪造锚点或写正式材料',async()=>{
 const state=await setup(),input=request(state);input.request.operation='review';input.request.anchors=[{id:'anchor-current',text:input.request.content}];
 let session=await invoke('begin-document-edit',input);assert.equal(session.request.operation,'review');
 const staged=await stage({opportunityId:'opp-1',editId:session.editId,content:input.request.content});assert.equal(staged.status,'reviewing',staged.message);
 const value=reviewInput(state,session,input.request.content),source=state.sources.find(s=>s.kind==='simulated');
 value.decisions=[{anchorId:'anchor-current',question:'具体日期是否已经双方确认？',evidenceIds:[evidenceCatalog(state).find(s=>s.role==='customer').evidenceId]}];
 const bad=structuredClone(value);bad.decisions[0].anchorId='another-document';assert.equal((await tool('submit-document-edit',bad)).status,'needs_revision');
 session=await invoke('begin-document-edit',input);await stage({opportunityId:'opp-1',editId:session.editId,content:input.request.content});value.editId=session.editId;
 const unanchored=structuredClone(value);delete unanchored.decisions[0].anchorId;assert.equal((await tool('submit-document-edit',unanchored)).status,'needs_revision');
 session=await invoke('begin-document-edit',input);await stage({opportunityId:'opp-1',editId:session.editId,content:input.request.content});value.editId=session.editId;
 assert.equal((await tool('submit-document-edit',{...value,content:'偷偷重写正文'})).status,'needs_revision');
 const result=await tool('submit-document-edit',value);assert.equal(result.status,'submitted',result.message);assert.equal(result.content,undefined);assert.equal(result.comments[0].anchorId,'anchor-current');assert.equal(result.comments[0].source.label,source.title);assert.deepEqual(await invoke('load','opp-1'),state);
});
test('FIT-DOC-08：加入会话仅放引用，明确发送后复核回原稿；旧快照拒绝，只读讨论不强行报错',async()=>{
 const state=await setup(),runtime=await guestRuntime(),calls=[];let tree=runtime.emptyTree();
 let releaseReport,reportRequested=false;const reportGate=new Promise(resolve=>{releaseReport=resolve;});
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'销售顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:async(entryKey,args)=>{if(args[0]?.action==='document-edit-report'){reportRequested=true;await reportGate;}return fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args});},invokeHost:async(operation,input)=>{assert.equal(operation,'conversation');calls.push(input);return null;}});
 const label=id=>{const node=tree.nodes[id];return node.type==='TextValue'?node.props.text:node.children.map(label).join('');},find=type=>Object.values(tree.nodes).find(n=>n.type===type);
 const wait=async predicate=>{const end=Date.now()+5000;while(!predicate()){assert(Date.now()<end,'未呈现预期会话引用');await new Promise(r=>setTimeout(r,10));}};
 const dispatch=(node,key,args=[])=>guest.dispatch('handoff',node.props[key].callbackId,args,`handoff-${++sequence}`);
 const click=async name=>{const button=Object.values(tree.nodes).find(n=>n.type==='button'&&label(n.id)===name);assert(button,name);await dispatch(button,'onClick');};
 guest.mount('handoff','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});
 try{
  await wait(()=>find('ConversationRoot'));await dispatch(find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'chat-context',readOnly:false}]);
  await click('已保存成果');await click('编辑与 AI 修改');await wait(()=>find('DocumentEditor'));
  const editor=find('DocumentEditor'),work=editor.props.value+'\n\n顾问补充说明。';await dispatch(editor,'onChange',[{documentId:editor.props.documentId,value:work,origin:'user'}]);
  const context={requestId:'shared-request-1',documentId:editor.props.documentId,label:'当前实施建议',scope:'selection',format:'text',instruction:'',content:'顾问补充说明。',context:work,status:'working'};
  await dispatch(find('DocumentEditor'),'onAddToConversation',[context]);assert.deepEqual(calls.map(c=>c.operation),['addReference']);assert.deepEqual(await invoke('load','opp-1'),state);
  const ref=calls.at(-1).payload;assert.equal(ref.type,'annotation');assert.equal(ref.value.comment,'');
  const tampered=structuredClone(ref);tampered.value.context.requestId='another-request';
  await assert.rejects(dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:'修改。',references:[tampered]}]),/变化/);
  await assert.rejects(dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:'修改。',references:[ref,{...ref,id:'another-reference'}]}]),/当前文档引用/);
  assert.deepEqual(await invoke('load','opp-1'),state);assert.equal(calls.some(c=>c.operation==='send'),false);
  const prepared=await dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:'结合我本轮补充的文档和图片，改写这段说明，不增加承诺。',references:[ref]}]);
  assert.equal(prepared.context.entry,'conversation');assert.equal(prepared.context.request.requestId,context.requestId);assert.equal(prepared.context.request.context,undefined);assert.equal(prepared.references[0].id,ref.id);
  const identity={eventId:'context-start',conversationId:'chat-context',turnId:'context-turn',executionId:'context-exec'};await dispatch(find('ConversationRoot'),'onTurnStarted',[identity]);
  await stage({opportunityId:'opp-1',editId:prepared.context.editId,content:'顾问补充的说明。'});
  const result=await tool('submit-document-edit',reviewInput(state,prepared.context,'顾问补充的说明。'));assert.equal(result.status,'submitted',result.message);
  const delivery=dispatch(find('ConversationRoot'),'onToolCall',[{...identity,eventId:'context-result',toolCallId:'submit-context',tool:{kind:'app',key:'submit-document-edit',name:'返回修改'},phase:'succeeded',result}]);
  await wait(()=>reportRequested);await dispatch(find('ConversationRoot'),'onTurnFinished',[{...identity,status:'completed'}]);releaseReport();await delivery;
  await wait(()=>find('DocumentEditor').props.aiResponse?.requestId===context.requestId);assert.equal(find('DocumentEditor').props.value,work);assert.deepEqual(await invoke('load','opp-1'),state);
  await dispatch(find('DocumentEditor'),'onAddToConversation',[{...context,requestId:'discuss-only',instruction:'仅解释，不改文。'}]);
  const discussed=await dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:'先解释这段的含义，不修改。',references:[calls.at(-1).payload]}]);assert.equal(discussed.context.entry,'conversation');
  const readIdentity={...identity,turnId:'read-turn',executionId:'read-exec'};await dispatch(find('ConversationRoot'),'onTurnStarted',[readIdentity]);await dispatch(find('ConversationRoot'),'onTurnFinished',[{...readIdentity,status:'completed'}]);
  assert.equal(find('DocumentEditor').props.aiResponse.requestId,context.requestId);assert.equal(find('DocumentEditor').props.value,work);
  await dispatch(find('DocumentEditor'),'onAddToConversation',[{...context,requestId:'stale-shared'}]);const staleRef=calls.at(-1).payload;
  await dispatch(find('DocumentEditor'),'onChange',[{documentId:context.documentId,value:work+'人工新补充。',origin:'user'}]);
  await assert.rejects(dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:'现在修改。',references:[staleRef]}]),/变化/);assert.deepEqual(await invoke('load','opp-1'),state);assert.equal(calls.some(c=>c.operation==='send'),false);
  await dispatch(find('DocumentEditor'),'onAICancel',[{documentId:context.documentId,requestId:'stale-shared'}]);
  assert.equal(calls.at(-1).operation,'removeReference');assert.equal(calls.at(-1).payload.id,staleRef.id);assert.deepEqual(await invoke('load','opp-1'),state);
 }finally{guest.unmount('handoff');}
});

test('FIT-DOC-09：20KB全文经真实 Guest prepareTurn 和原 Host 校验，按引用完整读取',async()=>{
 let state=await setup();state=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'long-fixture-adopt',command:{type:'adopt',candidate:request(state).candidate}});
 const runtime=await guestRuntime();let tree=runtime.emptyTree(),sent;
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),invokeHost:async(_,input)=>{sent=input.payload;return null;}});
 const find=type=>Object.values(tree.nodes).find(n=>n.type===type),label=id=>{const n=tree.nodes[id];return n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
 const wait=async predicate=>{const end=Date.now()+5000;while(!predicate()){assert(Date.now()<end,'长文编辑入口未就绪');await new Promise(r=>setTimeout(r,10));}};
 const dispatch=(node,key,args)=>guest.dispatch('long',node.props[key].callbackId,args,'long-'+ ++sequence);
 const click=async text=>{await wait(()=>Object.values(tree.nodes).some(n=>n.type==='button'&&label(n.id)===text));return dispatch(Object.values(tree.nodes).find(n=>n.type==='button'&&label(n.id)===text),'onClick',[]);};
 guest.mount('long','workbench',{params:{opportunityId:'opp-1',experience:'legacy'}});
 try{
  await wait(()=>find('ConversationRoot'));await dispatch(find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'long-conversation',readOnly:false}]);
  await click('已保存成果');await click('编辑与 AI 修改');await wait(()=>find('DocumentEditor'));
  const editor=find('DocumentEditor'),body='# 模拟长文\n\n'+('客户、联系人与商机协同；培训日期待双方确认。\n\n'.repeat(300));
  assert(Buffer.byteLength(body)>20000);await dispatch(editor,'onChange',[{documentId:editor.props.documentId,value:body,origin:'user'}]);
  await dispatch(find('DocumentEditor'),'onAIRequest',[{requestId:'long-real-host',documentId:editor.props.documentId,scope:'document',format:'markdown',instruction:'重组全文，保留全部事实。',content:body,context:body,anchors:[{id:'body',text:body}]}]);
  const prepared=await dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:sent.text,references:[]}]);
  assert.doesNotThrow(()=>runtime.assertTurnInput(prepared,[]));assert(Buffer.byteLength(JSON.stringify(prepared))<1500);
  const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId});assert.equal(read.status,'reading',read.message);assert.equal(JSON.parse(read.context.join('')).content,body);
  mock.db.denied.add('opp-1');const denied=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId});assert.equal(denied.status,'blocked');assert.equal(denied.context,undefined);mock.db.denied.clear();
  assert.deepEqual(await invoke('load','opp-1'),state);
 }finally{mock.db.denied.clear();guest.unmount('long');}
});
test('真实工具：跨文书来源只支持一致性，不晋升为完成事实，不自动改关联稿',async()=>{
 let state=await setup();state=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'related-fixture-adopt',command:{type:'adopt',candidate:request(state).candidate}});
 const session=await invoke('begin-document-edit',request(state));
 const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,readPart:'related'}),packet=JSON.parse(read.context.join('')),material=packet.references.find(r=>r.role==='material');
 assert(material);await stage({opportunityId:'opp-1',editId:session.editId,content:'当前修订。'});
 const value=reviewInput(state,session,'当前修订。');value.checks=[{topic:'completion',note:'错误地以旧稿证明完成',evidenceIds:[material.evidenceId]}];
 const denied=await tool('submit-document-edit',value);assert.equal(denied.status,'needs_revision');assert.equal(denied.issues[0].code,'evidence_role');
 value.checks=[{topic:'consistency',note:'仅核对旧稿与当前表达的关系，不据此确认完成。',evidenceIds:[material.evidenceId]}];value.impacts=[{kind:material.kind,note:'关联稿保持原文；本轮候选不自动修改它。'}];
 const result=await tool('submit-document-edit',value);assert.equal(result.status,'submitted',result.message);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId});assert.equal(report.checks[0].evidence[0].quote,material.text);assert.equal(report.impacts.length,0);assert.deepEqual(await invoke('load','opp-1'),state);
});
test('内部依据编号不进入新客户稿；只读核对已有编号不强迫改正文',async()=>{
 const state=await setup(),source=evidenceCatalog(state).find(r=>r.role==='customer'),input=request(state);let session=await invoke('begin-document-edit',input);
 await stage({opportunityId:'opp-1',editId:session.editId,content:'依据 '+source.evidenceId});
 const bad=await tool('submit-document-edit',reviewInput(state,session,'依据 '+source.evidenceId));assert.equal(bad.status,'needs_revision');assert.equal(bad.issues[0].code,'internal_reference');
 await stage({opportunityId:'opp-1',editId:session.editId,content:'依据客户纪要。'});
 assert.equal((await tool('submit-document-edit',{...reviewInput(state,session,'依据客户纪要。'),proposalRevision:2})).status,'submitted');
 input.request={...input.request,requestId:'review-id-text',operation:'review',content:'引用 '+source.evidenceId,context:'引用 '+source.evidenceId};session=await invoke('begin-document-edit',input);
 await stage({opportunityId:'opp-1',editId:session.editId,content:input.request.content});
 const checked=await tool('submit-document-edit',reviewInput(state,session,input.request.content));assert.equal(checked.status,'submitted');assert.equal(checked.content,undefined);assert.deepEqual(await invoke('load','opp-1'),state);
});

test('局部补丁保留其他原文，submit只能返回当前复核候选，不能最终偷换',async()=>{
 const state=await setup(),input=request(state),original='顾问确认流程后配置系统。培训暂定11月13日，仍需双方确认；客户验收尚未确认。';
 input.request={...input.request,content:original,context:'# 方案（模拟）\n\n'+original,instruction:'将培训暂定日期改为11月16日，其他内容不变。'};
 const session=await invoke('begin-document-edit',input),identity={opportunityId:'opp-1',editId:session.editId};
 await tool('review-document-edit',identity);
 const staged=await tool('review-document-edit',{...identity,edits:[{before:'11月13日',after:'11月16日'}]});
 assert.equal(staged.status,'reviewing',staged.message);const packet=JSON.parse(staged.context.join(''));
 assert.equal(packet.proposalRevision,1);assert.equal(packet.candidate,original.replace('11月13日','11月16日'));
 const attempted=await tool('submit-document-edit',{...reviewInput(state,session,original.replace('尚未确认','已经确认')),proposalRevision:1});
 assert.equal(attempted.status,'needs_revision');assert.equal(attempted.issues[0].code,'proposal_mismatch');
 const value={...reviewInput(state,session,packet.candidate),proposalRevision:1};delete value.content;
 const result=await tool('submit-document-edit',value);assert.equal(result.status,'submitted',result.message);assert.equal(result.content,packet.candidate);
 assert.deepEqual(await invoke('load','opp-1'),state);
});
test('复核只能在首次补丁范围纠正，旧版本不能提交且提交前不暴露报告',async()=>{
 const state=await setup(),input=request(state),original='培训暂定11月13日，仍需双方确认；验收尚未确认。';
 input.request={...input.request,content:original,context:original};
 const session=await invoke('begin-document-edit',input),identity={opportunityId:'opp-1',editId:session.editId};await tool('review-document-edit',identity);
 assert.equal((await tool('review-document-edit',{...identity,edits:[{before:'11月13日',after:'11月16日'}]})).status,'reviewing');
 const value={...reviewInput(state,session,original.replace('11月13日','11月16日')),proposalRevision:1};delete value.content;
 assert((await invoke('document-edit-report',identity)).error);
 const outside=await tool('review-document-edit',{...identity,edits:[{before:'验收尚未确认',after:'验收通过'}]});assert.equal(outside.status,'needs_revision');assert.equal(outside.issues[0].code,'edit_scope_expanded');
 const fixed=await tool('review-document-edit',{...identity,edits:[{before:'11月13日',after:'11月17日'}]});assert.equal(fixed.status,'reviewing',fixed.message);
 assert.equal(JSON.parse(fixed.context.join('')).proposalRevision,2);
 assert((await invoke('document-edit-report',identity)).error);
 assert.equal((await tool('submit-document-edit',value)).issues[0].code,'proposal_stale');
 const current=await tool('submit-document-edit',{...value,proposalRevision:2});assert.equal(current.status,'submitted',current.message);assert.equal(current.content,original.replace('11月13日','11月17日'));
 assert.deepEqual(await invoke('load','opp-1'),state);
});
test('空补丁可正常保持原稿，局部拒绝整段候选而显式全文仍支持重写',async()=>{
 const state=await setup(),input=request(state),session=await invoke('begin-document-edit',input),identity={opportunityId:'opp-1',editId:session.editId};await tool('review-document-edit',identity);
 const legacy=await tool('review-document-edit',{...identity,content:'整段新稿'});assert.equal(legacy.status,'needs_revision');assert.equal(legacy.issues[0].code,'local_edits_required');
 const same=await tool('review-document-edit',{...identity,edits:[]});assert.equal(same.status,'reviewing',same.message);assert.equal(JSON.parse(same.context.join('')).candidate,input.request.content);
 const value={...reviewInput(state,session,input.request.content),proposalRevision:1};delete value.content;
 assert.equal((await tool('submit-document-edit',value)).content,input.request.content);
 input.request={...input.request,scope:'document',format:'markdown'};const full=await invoke('begin-document-edit',input);
 const rewritten=await stage({opportunityId:'opp-1',editId:full.editId,content:'# 校订后的全文（模拟）'});assert.equal(rewritten.status,'reviewing',rewritten.message);
 assert.equal((await tool('submit-document-edit',{...reviewInput(state,full,'# 校订后的全文（模拟）'),proposalRevision:1})).status,'submitted');
});

test('候选已经返回编辑器后不能再次起稿，避免同一回合出现第二份结果',async()=>{
 const state=await setup(),input=request(state),session=await invoke('begin-document-edit',input),identity={opportunityId:'opp-1',editId:session.editId};
 const staged=await stage({...identity,content:'顾问校订。'});assert.equal(staged.status,'reviewing');
 const value=reviewInput(state,session,'顾问校订。');assert.equal((await tool('submit-document-edit',value)).status,'submitted');
 const before=await invoke('document-edit-report',identity);
 const late=await tool('review-document-edit',{...identity,edits:[{before:input.request.content,after:'迟到的第二份稿'}]});
 assert.equal(late.status,'needs_revision');assert.equal(late.issues[0].code,'proposal_submitted');
 assert.deepEqual(await invoke('document-edit-report',identity),before);
 const retried=structuredClone(value);retried.checks[0].note='重复提交不得覆盖首次报告。';
 assert.equal((await tool('submit-document-edit',retried)).content,'顾问校订。');assert.deepEqual(await invoke('document-edit-report',identity),before);
 assert.deepEqual(await invoke('load','opp-1'),state);
});

test('编号批注批量复核只改各自冻结选文，不接受全文或漏项，不提前保存',async()=>{
 const state=await setup(),input=request(state),body='相同原文\n\n顾问手改必须保留\n\n相同原文';
 const sha=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body)),hash=Buffer.from(sha).toString('hex');
 input.request={requestId:`batch-${++sequence}`,documentId:'draft-initial',scope:'document',operation:'replace',format:'markdown',instruction:'分别更清楚',content:body,context:body,annotations:[{id:'a',text:'相同原文',instruction:'改第一处',anchor:JSON.stringify({sha256:hash,from:1,to:5,scope:'selection'})},{id:'b',text:'相同原文',instruction:'改第二处',anchor:JSON.stringify({sha256:hash,from:25,to:29,scope:'selection'})}]};
 const session=await invoke('begin-document-edit',input);assert.equal(session.mode,'document-edit');assert.equal(session.request.annotations,undefined);
 const read=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId});assert.equal(JSON.parse(read.context.join('')).editMode,'annotationEdits');
 const rejected=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId,content:'绕过选区的全文'});assert.equal(rejected.status,'needs_revision');
 const staged=await tool('review-document-edit',{opportunityId:state.opportunityId,editId:session.editId,annotationEdits:[{id:'a',edits:[{before:'相同',after:'第一处'}]},{id:'b',edits:[{before:'相同',after:'第二处'}]}]});assert.equal(staged.status,'reviewing',staged.message);
 const packet=JSON.parse(staged.context.join(''));assert.deepEqual(packet.replacements,[{id:'a',content:'第一处原文'},{id:'b',content:'第二处原文'}]);
 assert.equal(packet.editMode,'annotationEdits');assert.equal(packet.candidate,undefined,'选区结果不能伪装成 JSON 字符串全文');
 assert.deepEqual(packet.changes.map(row=>({id:row.id,before:row.before,after:row.after})),[{id:'a',before:'相同原文',after:'第一处原文'},{id:'b',before:'相同原文',after:'第二处原文'}]);
 assert.equal(packet.length.originalCharacters,8);assert.equal(packet.length.candidateCharacters,10);
 const submission=reviewInput(state,session,undefined);delete submission.content;
 const result=await tool('submit-document-edit',submission);assert.equal(result.status,'submitted',result.message);assert.deepEqual(result.replacements,packet.replacements);assert.equal(result.content,undefined);
 assert.deepEqual(await invoke('load',state.opportunityId),state);
});
