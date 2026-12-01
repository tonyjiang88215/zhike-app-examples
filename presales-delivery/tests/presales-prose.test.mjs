import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {finishDelivery} from './helpers/preflight.mjs';

const mock=customerHttp(),originalFetch=globalThis.fetch;mock.globals();globalThis.fetch=mock.fetch;
const fixture=await buildFixture();after(async()=>{globalThis.fetch=originalFetch;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
const body='## 方案摘要\n\n建议先围绕工时填报和经理审核讨论项目试点。\n\n## 关键流程\n\n| 环节 | 建议安排 |\n| --- | --- |\n| 员工填报 | 按项目记录工时 |\n| 经理审核 | 明确项目内审核责任 |\n\n## 范围与推进\n\n版本、具体项目及日期待进一步明确。';
let ids;
test('完整正文→内部精确纠错→采用保存→重开；来源缺失或伪造拒绝，不伪称逐字绑定',async()=>{
 await invoke('start-presales',{opportunityId:'opp-1'});
 await invoke('provide-presales-material',{opportunityId:'opp-1',role:'company',title:'产品说明',text:'我方产品提供项目管理、工时填报与项目经理审核。版本与配置范围待核实。'});
 await invoke('provide-presales-material',{opportunityId:'opp-1',role:'customer',title:'客户补充',text:'客户补充：培训日期由双方确认。'});
 const p=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1'})).context.join(''));
 ids=[p.sources.find(s=>s.kind==='customer').id,p.sources.find(s=>s.kind==='official').id,p.standard.id];
 const doc={kind:'initial',title:'项目工时协同方案',content:body,sourceIds:ids};
 for(const sourceIds of [[],ids.slice(0,1),[...ids,'fake-source']]){
  const refused=await tool('review-delivery',{opportunityId:'opp-1',basis:p.basis,purpose:'customer',documents:[{...doc,sourceIds}],questions:[]});assert.equal(refused.status,'needs_revision');
 }
 const staged=await tool('review-delivery',{opportunityId:'opp-1',basis:p.basis,purpose:'customer',documents:[{...doc,content:body+'\n\n系统自动汇总。'}],questions:[]});assert.equal(staged.status,'reviewing',staged.message);
 const packet=JSON.parse(staged.context.join(''));assert.equal(packet.draft.documents[0].sourceBindings,undefined);assert.equal((await invoke('load','opp-1')).artifacts.length,0);
 // 显式修正替身只证明同一候选可纠错，不证明模型能自行发现业务错误。
 const source=p.sources.find(s=>s.id===ids[0]),supplement=p.sources.find(s=>s.title.includes('客户补充'));
 const submitted=await tool('suggest-delivery',{opportunityId:'opp-1',basis:p.basis,reviewId:staged.reviewId,corrections:[{kind:'initial',before:'系统自动汇总。',after:'实现方式应以已有产品依据为准。',reason:'测试：移除无依据的功能承诺。'}],checks:['facts','commitments','completion','consistency'].map(topic=>({topic,note:'管道测试，不充当语义验收。',evidence:[{sourceId:source.id,quote:source.text.slice(0,100)},...(topic==='facts'?[{sourceId:supplement.id,quote:supplement.text}]:[])]})),impacts:[],decisions:[]});assert.equal(submitted.status,'submitted',submitted.message);
 const candidate=await invoke('candidate','opp-1');assert.equal(candidate.documents[0].content,body+'\n\n实现方式应以已有产品依据为准。');assert.equal(candidate.documents[0].sourceBindings,undefined);
 assert(candidate.documents[0].sourceIds.includes(supplement.id),'实际复核引用的客户补充不能在版本来源关联中丢失');
 const saved=await invoke('save',{opportunityId:'opp-1',basis:p.basis,operationId:'prose-first',command:{type:'adopt',candidate}});assert(!saved.error,saved.error);assert.deepEqual(await invoke('load','opp-1'),saved);assert.equal(saved.artifacts[0].content,candidate.documents[0].content);assert.equal(mock.receipts.size,0);
});
test('正常正文仍使用精确局部修改；无许可全文和初稿入口覆盖均拒绝，旧版本不变',async()=>{
 const before=await invoke('load','opp-1'),old=before.artifacts.at(-1),session=await invoke('begin-revision',{opportunityId:'opp-1',text:'请精简第一段，其他不变',references:[],candidate:null});
 const read=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1',editId:session.editId})).context.join(''));
 const rewrite=await tool('edit-delivery',{opportunityId:'opp-1',basis:read.basis,editId:session.editId,edits:[],rewrites:[{kind:'initial',title:old.title,content:'擅自全文覆盖',sourceIds:ids}],newDocuments:[],titles:[]});assert.equal(rewrite.status,'needs_revision');
 assert.equal((await tool('review-delivery',{opportunityId:'opp-1',basis:read.basis,purpose:'customer',documents:[{kind:'initial',title:old.title,content:body,sourceIds:ids}],questions:[]})).status,'needs_revision');
 const unit=read.revision.documents[0].units.find(u=>u.text.includes('建议先围绕')),beforeText='建议先围绕工时填报和经理审核讨论项目试点。',afterText='建议先讨论工时填报与经理审核试点。';
 const staged=await tool('edit-delivery',{opportunityId:'opp-1',basis:read.basis,editId:session.editId,edits:[{kind:'initial',unitId:unit.id,before:beforeText,after:afterText}],rewrites:[],newDocuments:[],titles:[],citations:[{kind:'initial',sourceIds:[ids[0]]}]});assert.equal(staged.status,'reviewing',staged.message);await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:read.basis});
 const candidate=await invoke('candidate','opp-1');assert.equal(candidate.documents[0].content,old.content.replace(beforeText,afterText));
 assert(old.sourceIds.every(sourceId=>candidate.documents[0].sourceIds.includes(sourceId)),'补新依据不会抹掉未变正文仍依赖的产品与标准');
 const saved=await invoke('save',{opportunityId:'opp-1',basis:read.basis,operationId:'prose-local',command:{type:'adopt',candidate}});assert(!saved.error,saved.error);assert.equal(saved.artifacts[0].content,old.content);assert.equal(saved.artifacts.at(-1).sourceBindings,undefined);
});
test('原编辑器明确全文改为正常正文→原候选回传→保存新版本；局部不能借来源字段扩大权限',async()=>{
 const state=await invoke('load','opp-1'),original=state.artifacts.at(-1),request={requestId:'prose-editor-full',documentId:original.id,scope:'document',operation:'replace',format:'markdown',instruction:'请全文重写方案，保留事实与范围条件',content:original.content,context:original.content};
 const session=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:state.version,target:{type:'artifact',artifactId:original.id},request});assert(!session.error,session.error);
 const packet=JSON.parse((await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId})).context.join(''));assert.equal(packet.writingReferences.references.length,2);
 const content=body+'\n\n## 后续讨论\n\n围绕范围和版本继续讨论。';
 const supplement=state.sources.find(s=>s.title.includes('客户补充')),first=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content,sourceIds:[...ids,supplement.id]});assert.equal(first.status,'reviewing',first.message);const previousRevision=JSON.parse(first.context.join('')).proposalRevision;
 const staged=await tool('review-document-edit',{opportunityId:'opp-1',editId:session.editId,content,sourceIds:ids});assert.equal(staged.status,'reviewing',staged.message);const revision=JSON.parse(staged.context.join('')).proposalRevision;assert(revision>previousRevision,'来源关联变化也使旧候选复核版本失效');
 const input={opportunityId:'opp-1',editId:session.editId,proposalRevision:revision,checks:[{topic:'facts',note:'只验证来源和同候选合同。',evidenceIds:[packet.references.find(r=>r.role==='customer').evidenceId,packet.references.find(r=>r.sourceId===supplement.id).evidenceId]}],decisions:[],impacts:[]};assert.equal((await tool('submit-document-edit',{...input,proposalRevision:previousRevision})).status,'needs_revision');
 const submitted=await tool('submit-document-edit',input);assert.equal(submitted.status,'submitted',submitted.message);assert.equal(submitted.content,content);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:session.editId});assert.equal(report.sourceDraft.sourceBindings,undefined);assert.equal(report.sourceDraft.content,content);
 assert(report.sourceDraft.sourceIds.includes(supplement.id),'编辑器复核实际引用的来源也必须保存到版本关联');
 const saved=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'prose-editor-adopt',command:{type:'adopt',candidate:{opportunityId:'opp-1',basis:state.version,purpose:'customer',documents:[report.sourceDraft],questions:[]}}});assert(!saved.error,saved.error);assert.equal(saved.artifacts.find(d=>d.id===original.id).content,original.content);assert.equal(saved.artifacts.at(-1).content,content);assert.deepEqual(await invoke('load','opp-1'),saved);
 const latest=saved.artifacts.at(-1),local=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:saved.version,target:{type:'artifact',artifactId:latest.id},request:{...request,requestId:'prose-editor-local',documentId:latest.id,scope:'selection',format:'text',content:'围绕范围和版本继续讨论。',context:content}});assert(!local.error,local.error);
 const refused=await tool('review-document-edit',{opportunityId:'opp-1',editId:local.editId,sourceIds:ids,edits:[]});assert.equal(refused.status,'needs_revision');assert.equal((await invoke('load','opp-1')).version,saved.version);assert.equal(mock.receipts.size,0);
});
test('旧绑定稿只有明确全文许可后才能形成正常正文版本；历史原文绑定完整保留',async()=>{
 const state=await invoke('load','opp-1'),session=await invoke('begin-revision',{opportunityId:'opp-1',text:'请全文重写方案',references:[],candidate:null}),packet=JSON.parse((await tool('read-delivery',{opportunityId:'opp-1',editId:session.editId})).context.join(''));
 const customer=packet.sourceFragments.find(f=>f.role==='customer'),product=packet.sourceFragments.find(f=>f.role==='official');
 const staged=await tool('edit-delivery',{opportunityId:'opp-1',basis:state.version,editId:session.editId,edits:[],rewrites:[{kind:'initial',title:'原文绑定稿',content:`{{source:${customer.fragmentId}}}\n\n{{source:${product.fragmentId}}}`,recommendation:'建议讨论已有流程。'}],newDocuments:[],titles:[]});await finishDelivery(tool,staged,{opportunityId:'opp-1',basis:state.version});
 const bound=await invoke('save',{opportunityId:'opp-1',basis:state.version,operationId:'prose-legacy-seed',command:{type:'adopt',candidate:await invoke('candidate','opp-1')}});assert(!bound.error,bound.error);const old=bound.artifacts.at(-1);assert.equal(old.sourceBindings.length,2);
 const edit=await invoke('begin-document-edit',{opportunityId:'opp-1',basis:bound.version,target:{type:'artifact',artifactId:old.id},request:{requestId:'legacy-to-prose',documentId:old.id,scope:'document',operation:'replace',format:'markdown',instruction:'请全文重写为专业售前方案',content:old.content,context:old.content}});assert(!edit.error,edit.error);
 const context=JSON.parse((await tool('review-document-edit',{opportunityId:'opp-1',editId:edit.editId})).context.join('')),proposed=await tool('review-document-edit',{opportunityId:'opp-1',editId:edit.editId,content:body,sourceIds:ids});assert.equal(proposed.status,'reviewing',proposed.message);
 const submitted=await tool('submit-document-edit',{opportunityId:'opp-1',editId:edit.editId,proposalRevision:JSON.parse(proposed.context.join('')).proposalRevision,checks:[{topic:'facts',note:'旧稿兼容合同测试。',evidenceIds:[context.references.find(r=>r.role==='customer').evidenceId]}],impacts:[],decisions:[]});assert.equal(submitted.status,'submitted',submitted.message);
 const report=await invoke('document-edit-report',{opportunityId:'opp-1',editId:edit.editId});assert.equal(report.sourceDraft.sourceBindings,undefined);
 const saved=await invoke('save',{opportunityId:'opp-1',basis:bound.version,operationId:'legacy-to-prose',command:{type:'adopt',candidate:{opportunityId:'opp-1',basis:bound.version,purpose:'customer',documents:[report.sourceDraft],questions:[]}}});assert(!saved.error,saved.error);assert.deepEqual(saved.artifacts.find(d=>d.id===old.id),old);assert.equal(saved.artifacts.at(-1).content,body);assert.equal(saved.artifacts.at(-1).sourceBindings,undefined);
});
