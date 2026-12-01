import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {buildFixture} from './helpers/bundle.mjs';
import {customerHttp} from './helpers/customer-http.mjs';
import {deliver} from './helpers/preflight.mjs';
import {domain} from './helpers/domain.mjs';
const {materialCatalog}=await domain('material-catalog');
const mock=customerHttp(),original=globalThis.fetch;mock.globals();
const reference={kind:'attachment',attachmentId:'uploaded-1',sha256:'a'.repeat(64),segmentOrdinal:2,quote:'产品支持员工填报工时，项目经理审核。不包含财务核算。',method:'copied'};
let denied=false,revision='parse-1',messageText='这是我方产品说明，请用于售前方案。';const reads=[];
// 只替换平台HTTP；原句、归属与真实parser由后端Operation集成测试覆盖。
globalThis.fetch=async(input,options={})=>{
 if(new URL(input).pathname==='/v1/input-evidence/resolve'){
  const body=JSON.parse(options.body);reads.push(body);
  if(denied)return Response.json({code:'resource_not_found'},{status:404});
  if(body.reference.sha256!==reference.sha256||body.reference.quote!==reference.quote||body.reference.segmentOrdinal!==2)return Response.json({code:'invalid'},{status:422});
  if(body.revisionId&&body.revisionId!==revision)return Response.json({code:'changed'},{status:409});
  return Response.json({fileName:'产品介绍.pdf',quote:reference.quote,location:{chunk:2},revisionId:revision,verification:'source_verified',sourceContext:{messageText,segmentText:reference.quote,messageTruncated:false,segmentTruncated:false,sha256:'c'.repeat(64)}});
 }
 return mock.fetch(input,options);
};
const fixture=await buildFixture();after(async()=>{globalThis.fetch=original;await fixture.dispose();});
const invoke=(action,payload)=>fixture.modules.server.dispatchServerInvocation({kind:'server_function',entryKey:'server/functions/delivery',args:[{action,payload}]});
const tool=(key,input)=>fixture.modules.server.dispatchServerInvocation({kind:'agent_tool',entryKey:`agent-tool/presales-proposal-assistant/${key}`,input});
test('文档原句→App来源→起稿→保存重开；正文不能由模型替换，撤权和解析变更失败关闭',async()=>{
 await invoke('start-presales',{opportunityId:'opp-1'});
 const input={opportunityId:'opp-1',role:'company',conversationId:'conversation-1',messageId:'user-1',reference};
 const before=await invoke('load','opp-1'),inspection=await tool('use-input-document',input);assert.equal(inspection.status,'inspected',inspection.message);
 assert.deepEqual(await invoke('load','opp-1'),before,'查看资料不保存来源或业务版本');
 assert.equal(inspection.sourceContext.messageText,messageText);
 const use={...input,action:'save',contextHash:inspection.contextHash};
 assert.equal((await tool('use-input-document',{...use,role:'unknown'})).status,'needs_clarification');
 assert.deepEqual(await invoke('load','opp-1'),before,'未知归属不保存为产品或客户来源');
 assert.equal((await tool('use-input-document',{...use,contextHash:'f'.repeat(64)})).status,'unavailable');
 const oldText=messageText;messageText='这份其实是客户希望具备的功能。';assert.equal((await tool('use-input-document',use)).status,'unavailable');messageText=oldText;
 const imported=await tool('use-input-document',use);assert.equal(imported.status,'saved',imported.message);
 assert.equal(imported.sourceId,undefined);assert.equal(imported.basis,undefined,'会话保存结果不暴露内部编号');
 const state=await invoke('load','opp-1'),source=state.sources.find(s=>s.inputReference);
 assert.equal(source.text,reference.quote);assert.equal(source.kind,'official');assert.equal(source.inputReference.revisionId,revision);
 messageText='更正：这是客户希望具备的功能。';assert((await invoke('load','opp-1')).error,'新保存的来源必须识别归属说明变化');messageText=oldText;
 assert([...mock.db.files.values()].every(file=>!file.raw.includes(reference.quote)),'未采用前不把私有文档原句复制到商机附件');
 assert.equal((await tool('use-input-document',use)).status,'saved');assert.equal((await invoke('load','opp-1')).version,state.version,'同一来源重复提交不增加版本');
 assert.equal((await tool('use-input-document',{...input,text:'伪造模型摘要'})).status,'unavailable');
 assert.equal((await tool('use-input-document',{...input,reference:{...reference,quote:'自动核算收入'}})).status,'unavailable');
 assert.equal((await invoke('load','opp-1')).version,state.version);
 const read=await tool('read-delivery',{opportunityId:'opp-1'});assert.equal(read.status,'ready',read.message);const p=JSON.parse(read.context.join(''));
 await deliver(tool,{opportunityId:'opp-1',basis:p.basis,purpose:'customer',questions:[],documents:[{kind:'initial',title:'售前方案',content:`## 客户资料\n\n{{source:${p.sourceFragments.find(f=>f.role==='customer').fragmentId}}}\n\n## 产品资料\n\n{{source:${p.sourceFragments.find(f=>f.sourceId===source.id).fragmentId}}}\n\n` ,recommendation:'建议讨论员工填报、项目经理审核流程。',sourceIds:[source.id,p.standard.id,p.sources.find(s=>s.recordSource).id]}]});
 const candidate=await invoke('candidate','opp-1');const saved=await invoke('save',{opportunityId:'opp-1',basis:candidate.basis,operationId:'adopt-input-document',command:{type:'adopt',candidate}});assert(!saved.error,saved.error);
 assert.equal((await invoke('load','opp-1')).artifacts[0].content,saved.artifacts[0].content);
 const reopened=await invoke('load','opp-1'),catalog=materialCatalog(reopened.sources,reopened.artifacts[0].sourceIds,p.standard.id),uploaded=catalog.filter(group=>group.origin==='attachment');
 assert.equal(uploaded.length,1);assert.equal(uploaded[0].title,'产品介绍.pdf');assert.deepEqual(uploaded[0].usedSourceIds,[source.id]);assert.equal(uploaded[0].sources[0].text,reference.quote);
 const readsBefore=reads.length;denied=true;const hidden=await invoke('load','opp-1');assert(hidden.error);assert(!JSON.stringify(hidden).includes(reference.quote));assert.equal((await tool('read-delivery',{opportunityId:'opp-1'})).status,'unavailable');
 assert((await invoke('save',{opportunityId:'opp-1',basis:saved.version,operationId:'adopt-revoked',command:{type:'adopt',candidate}})).error);assert(reads.length>readsBefore);
 denied=false;revision='parse-2';assert((await invoke('load','opp-1')).error);revision='parse-1';assert.equal((await invoke('load','opp-1')).version,saved.version);assert.equal(mock.receipts.size,0);
 mock.db.member='delivery';mock.globals();assert((await invoke('load','opp-1')).error,'其他成员不能借商机快照取得原句');mock.db.member='sales';mock.globals();assert.equal((await invoke('load','opp-1')).version,saved.version);
});
test('旧版上传来源仍按原版本回查，新来源缺少上下文时失败关闭',async()=>{
 const {sourceDigest}=await domain('../server/record-sources'),{inputSource,verifyInputSources}=await domain('../server/input-evidence');
 const inputReference={conversationId:'conversation-1',messageId:'user-1',reference,revisionId:'parse-1'},title='文档：产品介绍.pdf · 片段2';
 const hash=await sourceDigest(JSON.stringify(['official',title,inputReference]),reference.quote);
 const legacy={id:`input-${hash.slice(0,40)}`,kind:'official',title,text:reference.quote,inputReference};
 const resolved={fileName:'产品介绍.pdf',quote:reference.quote,location:{chunk:2},revisionId:'parse-1',verification:'source_verified'};
 await verifyInputSources([legacy],{request:async()=>resolved});
 await assert.rejects(inputSource('official',inputReference,resolved),'新保存不得退回缺少上下文的旧式来源');
});
