import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {deliver,finishDelivery} from './helpers/preflight.mjs';
const mock=customerHttp(),original=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
test('CRM原文→用户产品文档与标准→工具候选→保存回读；不写Note、不内置企业事实',async()=>{
 const started=await invoke('start-presales',{opportunityId:'opp-1'});assert(!started.error,started.error);
 const state=started.state;assert.equal(state.sources.filter(s=>s.kind==='official').length,0);assert.equal(state.sources.filter(s=>s.recordSource).length,2);assert.equal(mock.receipts.size,0);
 assert.equal(started.context.account.data.displayLabel,'海岳数字科技');assert.equal(started.context.truth.data.availability.status,'partial');
 assert.equal((await invoke('start-presales',{opportunityId:'opp-1'})).state.version,state.version);
 const company={opportunityId:'opp-1',role:'company',title:'产品介绍.md',text:'我方支持项目与工时管理；具体版本和配置范围需核实。'};
 const provided=await invoke('provide-presales-material',company);assert(!provided.error,provided.error);assert.equal(provided.sources.at(-1).text,company.text);
 assert.equal((await invoke('provide-presales-material',company)).version,provided.version);
 const ready=await invoke('provide-presales-material',{opportunityId:'opp-1',role:'standard',title:'客户讨论方案标准v2.md',text:'# 售前方案标准\n写清现状目标、需求与能力匹配、建议流程、范围边界。不推导客户已购买。'});assert(!ready.error,ready.error);
 const read=await tool('read-delivery',{opportunityId:'opp-1'});assert.equal(read.status,'ready',read.message);const p=JSON.parse(read.context.join(''));assert.deepEqual(p.kinds,['initial']);assert.equal(p.standard.id,ready.sources.at(-1).id);assert.equal(p.standard.status,'reference');assert.equal(p.businessContext.account.data.displayLabel,'海岳数字科技');
 assert.deepEqual(p.questions,[],'首版不得凭空给客户增加确认人与排除项任务');
 for(const reference of p.writingReferences.references){
  const bytes=await readFile(`resources/authoring/${reference.markdownFileName}`);
  assert.equal(reference.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(reference.text,bytes.toString('utf8').replace(/<!-- page -->\n?/g,''));
 }
 assert.equal(p.writingReferences.references.length,2);
 assert(!p.sources.some(source=>p.writingReferences.references.some(reference=>reference.kind==='example'&&reference.text===source.text)),'写作示范不自动成为业务依据');
 assert(!p.sourceFragments.some(fragment=>p.writingReferences.references.some(reference=>reference.text.includes(fragment.text))),'示范不生成可引用的客户或产品事实片段');
 assert.equal((await invoke('load','opp-1')).version,ready.version,'读取写作参考不得改动来源或旧版本');
 const cf=p.sourceFragments.find(f=>f.role==='customer'),pf=p.sourceFragments.find(f=>f.role==='official');
 const doc={kind:'initial',title:'售前方案',content:`## 客户资料

{{source:${cf.fragmentId}}}

## 能力依据

{{source:${pf.fragmentId}}}

` ,recommendation:'建议讨论填报和审核流程。',sourceIds:[ready.sources.find(s=>s.recordSource?.kind==='notes').id,provided.sources.at(-1).id,p.standard.id]};
 const staged=await tool('review-delivery',{opportunityId:'opp-1',basis:ready.version,purpose:'customer',documents:[doc],questions:[]});assert.equal(staged.status,'reviewing',staged.message);const reviewContext=JSON.parse(staged.context.join(''));
 assert.equal(reviewContext.editableUnits.find(d=>d.kind==='initial')?.units.map(u=>u.text).join(''),reviewContext.draft.documents[0].content,'首次复核展示的正文必须与实际允许修正的候选一致');
 await deliver(tool,{opportunityId:'opp-1',basis:ready.version,purpose:'customer',documents:[doc],questions:[]});const pending=await invoke('candidate','opp-1');assert.equal(pending.documents[0].content,reviewContext.draft.documents[0].content);assert.equal(pending.documents[0].sourceBindings.length,2);
 const saved=await invoke('save',{opportunityId:'opp-1',basis:pending.basis,operationId:'presales-adopt',command:{type:'adopt',candidate:pending}});assert(!saved.error,saved.error);assert.deepEqual((await invoke('load','opp-1')).artifacts[0].sourceIds,doc.sourceIds);assert.equal(saved.commitment,null);assert.deepEqual(saved.requirements,[]);assert.equal(mock.receipts.size,0);
 mock.crm.data.notes['note-1'].content='最新试点改为5个项目，日期尚未明确。';mock.crm.data.notes['note-1'].updatedAt=new Date().toISOString();assert.equal((await tool('read-delivery',{opportunityId:'opp-1'})).status,'unavailable');const refreshed=await invoke('start-presales',{opportunityId:'opp-1'});assert.deepEqual(refreshed.state.artifacts,saved.artifacts);assert(refreshed.state.version>saved.version);assert.equal(mock.receipts.size,0);
});
test('拒绝纯链接、遗漏产品或标准、跨商机与撤权，不伪造已读正文',async()=>{
 assert((await invoke('provide-presales-material',{opportunityId:'opp-1',role:'company',title:'官网',text:'https://www.77hub.com'})).error);
 const before=await invoke('load','opp-1'),read=await tool('read-delivery',{opportunityId:'opp-1'}),p=JSON.parse(read.context.join(''));
 const candidate={opportunityId:'opp-1',basis:before.version,purpose:'customer',documents:[{kind:'initial',title:'售前方案',content:'日期待确认',sourceIds:[p.sources.find(s=>s.recordSource).id]}],questions:[]};assert.equal((await tool('review-delivery',candidate)).status,'needs_revision');
 const root='/objects/opportunities/records/opp-1';mock.crm.overrides.set(root,403);const hidden=await invoke('start-presales',{opportunityId:'opp-1'});assert(hidden.error);assert(!hidden.state);mock.crm.overrides.delete(root);
 mock.crm.data.pages.notes.items.push({objectSlug:'notes',recordId:'note-2',displayLabel:'另一单',revision:1,values:{}});const cross=await invoke('start-presales',{opportunityId:'opp-1'});assert(!JSON.stringify(cross).includes('不可带入的另一单折扣'));
});
test('首版真实Guest：直接进入获权商机→提供正文→刷新重开；Conversation绑定新顾问且不提供实施确认',async()=>{
 mock.crm.data.pages.notes.items=mock.crm.data.pages.notes.items.filter(row=>row.recordId!=='note-2');
 const {guestRuntime}=await import('./helpers/guest.mjs');const runtime=await guestRuntime();let tree=runtime.emptyTree();
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args})});
 const descendants=n=>!n||n.props.hidden?[]:[n,...n.children.flatMap(id=>descendants(tree.nodes[id]))],visible=()=>tree.roots.flatMap(id=>descendants(tree.nodes[id])),label=id=>{const n=tree.nodes[id];return !n?'':n.type==='TextValue'?n.props.text:n.children.map(label).join('');};
 const wait=async test=>{const end=Date.now()+6000;while(!test()){if(Date.now()>end)assert.fail('未进入售前界面：'+visible().filter(n=>n.props.role==='alert').map(n=>label(n.id)).join('；'));await new Promise(r=>setTimeout(r,10));}};
 const click=async name=>{await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)===name&&!n.props.disabled));const n=visible().find(n=>n.type==='button'&&label(n.id)===name);await guest.dispatch('presales',n.props.onClick.callbackId,[],name);};
 const edit=async(name,value)=>{const field=visible().find(n=>n.type==='label'&&label(n.id)===name),control=field&&descendants(field).find(n=>n.props.onChange);assert(control);await guest.dispatch('presales',control.props.onChange.callbackId,[{target:{value}}],name);};
 guest.mount('presales','workbench',{params:{opportunityId:'opp-1'}});
 try{
  await wait(()=>visible().some(n=>n.type==='ConversationRoot'));assert.equal(visible().find(n=>n.type==='ConversationRoot').props.agentId,'presales-proposal-assistant');assert(!visible().some(n=>n.type==='button'&&label(n.id)==='业务确认'));
  await click('资料');await edit('文档名称','补充的技术说明.md');await edit('文档正文','用户提供的产品技术边界：不承诺实时接口，适用版本以书面资料为准。');await click('保存资料供方案使用');
  await wait(()=>visible().some(n=>n.type==='summary'&&label(n.id).includes('补充的技术说明')));assert.equal(mock.receipts.size,0);
  const saved=await invoke('load','opp-1');assert.equal(saved.sources.at(-1).text,'用户提供的产品技术边界：不承诺实时接口，适用版本以书面资料为准。');assert.equal(saved.sources.at(-1).kind,'official');
  guest.unmount('presales');tree=runtime.emptyTree();guest.mount('presales','workbench',{params:{opportunityId:'opp-1'}});await wait(()=>visible().some(n=>n.type==='ConversationRoot'));await click('资料');await wait(()=>visible().some(n=>n.type==='summary'&&label(n.id).includes('补充的技术说明')));assert.equal(mock.receipts.size,0);
 }finally{guest.unmount('presales');}
});
test('来源绑定起稿→内部复核→采用回读；拒绝自由重写与篡改，不增加CRM副作用',async()=>{
 const state=await invoke('load','opp-1'),read=await tool('read-delivery',{opportunityId:'opp-1'}),p=JSON.parse(read.context.join(''));
 assert(Array.isArray(p.sourceFragments),'真实读取须提供程序生成的完整来源片段');
 const customer=p.sourceFragments.find(f=>f.role==='customer'),product=p.sourceFragments.find(f=>f.role==='official');
 const doc={kind:'initial',title:'来源绑定方案',content:`## 客户沟通\n\n{{source:${customer.fragmentId}}}\n\n## 产品依据\n\n{{source:${product.fragmentId}}}\n\n` ,recommendation:'建议结合试点讨论梳理填报与审核流程。',sourceIds:[customer.sourceId,product.sourceId,p.standard.id]};
 const fresh=await invoke('begin-revision',{opportunityId:'opp-1',text:'请全文重写方案',references:[],candidate:null});assert(!fresh.error,fresh.error);
 const staged=await tool('edit-delivery',{opportunityId:'opp-1',basis:state.version,editId:fresh.editId,edits:[],rewrites:[doc],newDocuments:[],titles:[]});assert.equal(staged.status,'reviewing',staged.message);
 const context=JSON.parse(staged.context.join(''));assert.equal(context.draft.documents[0].sourceBindings.length,2);assert(!context.draft.documents[0].content.includes('{{source:'));
 const {finishDelivery}=await import('./helpers/preflight.mjs');await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:state.version});const pending=await invoke('candidate','opp-1');
 assert.equal(pending.documents[0].sourceBindings.length,2);const count=mock.db.files.size;
 const bad=structuredClone(pending);bad.documents[0].sourceBindings[0].sha256='0'.repeat(64);assert((await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'forged-binding',command:{type:'adopt',candidate:bad}})).error);assert.equal(mock.db.files.size,count);
 const saved=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'bound-adopt',command:{type:'adopt',candidate:pending}});assert(!saved.error,saved.error);const docSaved=(await invoke('load','opp-1')).artifacts.at(-1);assert.deepEqual(docSaved.sourceBindings,pending.documents[0].sourceBindings);
 const manual=await invoke('save',{opportunityId:'opp-1',basis:saved.version,operationId:'manual-bound-edit',command:{type:'revise',artifactId:docSaved.id,title:docSaved.title,content:docSaved.content.replace(customer.text,'用户手工改写此段')}});assert(!manual.error,manual.error);assert.equal(manual.artifacts.at(-1).sourceBindings.length,1);assert.equal(manual.artifacts.at(-2).sourceBindings.length,2);assert.equal(mock.receipts.size,0);
});
test('文档内AI守住原文绑定，明确全文可重新选源；保留编辑器同候选和版本保存',async()=>{
 const state=await invoke('load','opp-1'),doc=state.artifacts.at(-2),current=state.artifacts.at(-1);
 // 当前最新版含一处人工改写；保留仍有效的产品原文。
 const request={requestId:'bound-inline',documentId:current.id,scope:'document',operation:'replace',format:'markdown',instruction:'全文重写，保留有依据的内容',content:current.content,context:current.content};
 let session=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:state.version,target:{type:'artifact',artifactId:current.id},request});assert(!session.error,session.error);
 const loaded=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId});const packet=JSON.parse(loaded.context.join(''));assert(packet.sourceFragments?.length);
 const cf=packet.sourceFragments.find(f=>f.role==='customer'),pf=packet.sourceFragments.find(f=>f.role==='official');
 const staged=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content:`## 产品依据\n\n{{source:${pf.fragmentId}}}\n\n## 客户沟通\n\n{{source:${cf.fragmentId}}}\n\n` ,recommendation:'建议先讨论填报流程。'});assert.equal(staged.status,'reviewing',staged.message);
 const final=JSON.parse(staged.context.join('')),basis=packet.references.find(r=>r.role==='customer');
 const submitted=await tool('submit-document-edit',{opportunityId:'opp-1',editId:session.editId,proposalRevision:final.proposalRevision,checks:[{topic:'facts',note:'测试合同，非语义保证。',evidenceIds:[basis.evidenceId]}],impacts:[],decisions:[]});assert.equal(submitted.status,'submitted',submitted.message);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId});assert.equal(report.sourceDraft.content,submitted.content);assert.equal(report.sourceDraft.sourceBindings.length,2);
 const saved=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'editor-bound-full',command:{type:'revise',artifactId:current.id,title:current.title,content:submitted.content,sourceIds:report.sourceDraft.sourceIds,sourceBindings:report.sourceDraft.sourceBindings}});assert(!saved.error,saved.error);assert.equal(saved.artifacts.at(-1).sourceBindings.length,2);assert.equal(saved.artifacts.find(d=>d.id===doc.id).content,doc.content);
 await invoke('cancel-document-edit',{opportunityId:'opp-1',editId:session.editId});
 const latest=saved.artifacts.at(-1),b=latest.sourceBindings[0],selected=latest.content.slice(b.start,b.end);
 session=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:saved.version,target:{type:'artifact',artifactId:latest.id},request:{...request,requestId:'bound-selection',documentId:latest.id,scope:'selection',format:'text',instruction:'改短',content:selected,context:latest.content}});assert(!session.error,session.error);
 await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId});const refused=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,edits:[{before:selected,after:'系统自动汇总。'}]});assert.equal(refused.status,'needs_revision');assert.equal((await invoke('load','opp-1')).version,saved.version);await invoke('cancel-document-edit',{opportunityId:'opp-1',editId:session.editId});
});
test('真实Guest：明确全文改写返回原编辑器，采用后保存新绑定，手工改写取消失配标记',async()=>{
 const {guestRuntime}=await import('./helpers/guest.mjs');const runtime=await guestRuntime();let tree=runtime.emptyTree(),sent;
 const guest=runtime.createGuestRuntime(fixture.modules.client.createClientApp,m=>{if(m.type==='ui_patch')tree=runtime.applyTreePatch(tree,m.patch);},{currentUser:{workspaceMemberId:'sales',displayName:'顾问',primaryEmailAddress:null,avatarUrl:null},invokeServerFunction:(entryKey,args)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey,args}),invokeHost:async(operation,input)=>{if(operation==='conversation'&&input.operation==='send')sent=input.payload;return null;}});
 const descendants=n=>!n||n.props.hidden?[]:[n,...n.children.flatMap(id=>descendants(tree.nodes[id]))],visible=()=>tree.roots.flatMap(id=>descendants(tree.nodes[id])),label=id=>{const n=tree.nodes[id];return !n?'':n.type==='TextValue'?n.props.text:n.children.map(label).join('');},find=type=>visible().find(n=>n.type===type);
 let sequence=0;const dispatch=(n,key,args=[])=>guest.dispatch('bound-view',n.props[key].callbackId,args,`bound-${++sequence}`),wait=async predicate=>{const end=Date.now()+6000;while(!predicate()){assert(Date.now()<end,'未进入来源绑定编辑状态');await new Promise(r=>setTimeout(r,10));}},click=async name=>{await wait(()=>visible().some(n=>n.type==='button'&&label(n.id)===name&&!n.props.disabled));await dispatch(visible().find(n=>n.type==='button'&&label(n.id)===name),'onClick');};
 guest.mount('bound-view','workbench',{params:{opportunityId:'opp-1'}});
 try{
  await wait(()=>find('ConversationRoot'));await dispatch(find('ConversationRoot'),'onState',[{canSend:true,status:'idle',conversationId:'bound-chat',readOnly:false}]);await click('旧方案与 PDF');await wait(()=>find('DocumentEditor')&&!find('DocumentEditor').props.disabled);
  const before=await invoke('load','opp-1'),editor=find('DocumentEditor'),req={requestId:'bound-ui-full',documentId:editor.props.documentId,scope:'document',format:'markdown',operation:'replace',instruction:'请全文重写方案，保留依据并调整章节',content:editor.props.value,context:editor.props.value};
  await dispatch(editor,'onAIRequest',[req]);assert.equal(sent.text,req.instruction);const prepared=await dispatch(find('ConversationRoot'),'onPrepareTurn',[{text:sent.text,references:[]}]);const identity={eventId:'bound-start',conversationId:'bound-chat',turnId:'bound-turn',executionId:'bound-execution'};await dispatch(find('ConversationRoot'),'onTurnStarted',[identity]);
  const read=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId}),packet=JSON.parse(read.context.join('')),cf=packet.sourceFragments.find(f=>f.role==='customer'),pf=packet.sourceFragments.find(f=>f.role==='official');
  const staged=await tool('review-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId,content:`## 能力依据\n\n{{source:${pf.fragmentId}}}\n\n## 沟通记录\n\n{{source:${cf.fragmentId}}}\n\n` ,recommendation:'建议讨论填报与审核。'});assert.equal(staged.status,'reviewing',staged.message);const result=await tool('submit-document-edit',{opportunityId:'opp-1',editId:prepared.context.editId,proposalRevision:JSON.parse(staged.context.join('')).proposalRevision,checks:[{topic:'facts',note:'只验证真实Guest合同。',evidenceIds:[packet.references.find(r=>r.role==='customer').evidenceId]}],impacts:[],decisions:[]});assert.equal(result.status,'submitted',result.message);
  await dispatch(find('ConversationRoot'),'onToolCall',[{...identity,eventId:'bound-result',toolCallId:'bound-submit',tool:{kind:'app',key:'submit-document-edit',name:'返回修改'},phase:'succeeded',result}]);await wait(()=>find('DocumentEditor').props.aiResponse?.content===result.content);assert.equal((await invoke('load','opp-1')).version,before.version);
  await dispatch(find('ConversationRoot'),'onTurnFinished',[{...identity,status:'completed'}]);await dispatch(find('DocumentEditor'),'onChange',[{documentId:req.documentId,value:result.content,origin:'ai'}]);await click('保存版本');await wait(()=>visible().some(n=>n.type==='TextValue'&&n.props.text===`已保存第 ${before.artifacts.filter(d=>d.kind==='initial').length+1} 版`));const saved=await invoke('load','opp-1');assert.equal(saved.version,before.version+1);assert.equal(saved.artifacts.at(-1).sourceBindings.length,2);assert.equal(saved.artifacts.at(-1).content,result.content);
  const manual=result.content.replace(cf.text,'顾问手工修订的业务表述。');await dispatch(find('DocumentEditor'),'onChange',[{documentId:find('DocumentEditor').props.documentId,value:manual,origin:'user'}]);await click('保存版本');await wait(()=>visible().some(n=>n.type==='TextValue'&&n.props.text===`已保存第 ${saved.artifacts.filter(d=>d.kind==='initial').length+1} 版`));assert.equal((await invoke('load','opp-1')).artifacts.at(-1).sourceBindings.length,1);assert.equal(mock.receipts.size,0);
 }finally{guest.unmount('bound-view');}
});
test('已有稿误走初稿入口时返回正确修改会话，不能误报成缺少来源列表',async()=>{
 const state=await invoke('load','opp-1'),session=await invoke('begin-revision',{opportunityId:'opp-1',text:'请全文重写方案',references:[],candidate:null});
 const wrong=await tool('review-delivery',{opportunityId:'opp-1',basis:state.version,purpose:'customer',documents:[{kind:'initial',title:'重新组织',content:'# 客户资料',recommendation:'建议继续讨论。'}],questions:[]});
 assert.equal(wrong.status,'needs_revision');assert(wrong.message.includes('edit-delivery'));assert(wrong.message.includes(session.editId));assert.equal((await invoke('load','opp-1')).version,state.version);
});
test('公共工作区明确新起稿：旧方案只作参考，新候选不受旧稿单元限制也不改写旧版本',async()=>{
 const before=await invoke('load','opp-1');assert(before.artifacts.length>0);
 const started=await invoke('begin-workspace-draft',{opportunityId:'opp-1',text:'生成300字的新简报。'});assert(!started.error,started.error);
 const read=await tool('read-delivery',{opportunityId:'opp-1'}),packet=JSON.parse(read.context.join(''));
 assert.equal(packet.writingInstruction,'生成300字的新简报。');assert.equal(packet.existingMaterials.length,0);assert(packet.referenceMaterials.length>0);assert(packet.referenceMaterials.every(row=>!Object.hasOwn(row,'content')),'旧稿正文不进入新起稿默认上下文');assert.equal(packet.revision.documents.length,0);
 const customer=packet.sources.find(row=>row.kind==='customer'),product=packet.sources.find(row=>row.inputReference||row.kind==='official');
 const staged=await tool('review-delivery',{opportunityId:'opp-1',basis:before.version,purpose:'customer',documents:[{kind:'initial',title:'新起一份简报',content:'## 新稿\n\n预算仍待双方确认，产品条件仍需核实。',sourceIds:[customer.id,product.id]}],questions:[]});assert.equal(staged.status,'reviewing',staged.message);
 await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:before.version});assert.deepEqual(await invoke('load','opp-1'),before,'新稿候选不写入旧JSON');
 const root=await invoke('artifact-workspace-open','opp-1'),candidate=await invoke('candidate','opp-1'),opened=await invoke('artifact-workspace-stage',{opportunityId:'opp-1',workspaceId:root.workspaceId,candidate});
 assert(!opened.error,opened.error);assert.equal(opened.initialDraft.target.workspaceId,root.workspaceId);assert.equal(opened.initialDraft.value,candidate.documents[0].content);assert.deepEqual(await invoke('load','opp-1'),before);
});
