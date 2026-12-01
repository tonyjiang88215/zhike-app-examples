import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const api=await domain('source-bindings').catch(()=>({}));
test('新售前稿正常编排正文，显式来源不伪装成逐字绑定；旧引文合同仍可读取',async()=>{
 const refs=[{id:'customer-now',kind:'customer',title:'客户沟通',text:'讨论8项目约30人。'},{id:'product-now',kind:'official',title:'产品文档',text:'支持工时填报和经理审核。'},{id:'standard-now',kind:'method',title:'方案标准',text:'按业务流程说明。'}];
 const body='## 总体方案\n\n建议以项目工时填报和经理审核为核心，先讨论试点范围。\n\n| 环节 | 建议 |\n| --- | --- |\n| 经理审核 | 明确审核责任 |';
 const draft=await api.composePresalesDraft(refs,{kind:'initial',title:'项目工时协同方案',content:body,sourceIds:refs.map(r=>r.id)});
 assert.equal(draft.content,body);assert.equal(draft.sourceBindings,undefined);assert.deepEqual(draft.sourceIds,refs.map(r=>r.id));await api.assertSourceBindings(refs,draft);
 for(const ids of [[],['customer-now','standard-now'],['product-now','standard-now'],['customer-now','product-now','standard-now','example']])await assert.rejects(()=>api.composePresalesDraft(refs,{...draft,sourceIds:ids}));
 const fragments=await api.sourceFragments(refs),legacy=await api.composePresalesDraft(refs,{kind:'initial',title:'原文稿',content:`{{source:${fragments[0].fragmentId}}}\n\n{{source:${fragments[1].fragmentId}}}`,sourceIds:[]},'建议讨论。');assert.equal(legacy.sourceBindings.length,2);await api.assertSourceBindings(refs,legacy);
});
test('当前标准由App关联：模型只选业务资料，旧默认标准不能覆盖用户标准',async()=>{
 const refs=[{id:'old-method',kind:'method',title:'默认标准',text:'默认结构'},{id:'customer-now',kind:'customer',title:'客户沟通',text:'先讨论试点。'},{id:'product-now',kind:'official',title:'产品说明',text:'支持填报。'},{id:'current-method',kind:'method',title:'用户标准',text:'按用户明确标准。'}];
 for(const ids of [['customer-now','product-now'],['customer-now','product-now','old-method']]){
  const doc=await api.composePresalesDraft(refs,{kind:'initial',title:'方案',content:'## 方案\n\n建议讨论填报试点。',sourceIds:ids});assert.deepEqual(doc.sourceIds,['customer-now','product-now','current-method']);
 }
});
test('结构化标题只呈现一次：清除正文重复总标题，保留业务章节和正文含义',async()=>{
 const refs=[{id:'c',kind:'customer',title:'客户',text:'讨论试点'},{id:'p',kind:'official',title:'产品',text:'支持填报'},{id:'m',kind:'method',title:'标准',text:'方案'}],base={kind:'initial',title:'试点方案',sourceIds:['c','p']},body='## 方案摘要\n\n建议讨论试点。\n\n# 范围\n\n本期范围尚未确定。';
 const doc=await api.composePresalesDraft(refs,{...base,content:'# 试点方案\n\n'+body});assert.equal(doc.title,'试点方案');assert.equal(doc.content,body);
 assert.equal((await api.composePresalesDraft(refs,{...base,content:'# 业务现状\n\n'+body})).content,'# 业务现状\n\n'+body);
 await assert.rejects(()=>api.composePresalesDraft(refs,{...base,content:'# 试点方案'}));
});
const sources=[{id:'customer',kind:'customer',title:'沟通纪要',text:'我们希望先讨论10个项目、约40名用户的试点。现在员工填报工时，项目经理审核。希望减少重复汇总。具体试点项目、上线日期与验收口径尚未确定。\n内部销售备注：折扣底线不得写入客户稿。'},{id:'product',kind:'official',title:'产品介绍',text:'提供工时填报和项目经理审核。具体版本、许可和配置范围需核实。'},{id:'method',kind:'method',title:'方案标准',text:'写清目标与流程，不代表任何能力。'}];
test('完整来源单元保留讨论和条件，不允许模板当事实或伪造片段',async()=>{
 assert.equal(typeof api.sourceFragments,'function');const fragments=await api.sourceFragments(sources);assert.equal(fragments.length,3);assert.equal(fragments[0].text,sources[0].text.split('\n')[0]);
 const ids=[fragments[0].fragmentId,fragments[2].fragmentId];const doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`## 客户沟通\n\n{{source:${ids[0]}}}\n\n## 能力依据\n\n{{source:${ids[1]}}}`,sourceIds:['customer','product','method']},'建议先试行填报，再由项目经理审核。');
 assert.equal(doc.sourceBindings.length,2);await api.assertSourceBindings(sources,doc);assert(doc.content.includes('希望先讨论10个项目'));assert(doc.content.includes('客户资料原文'));assert(doc.content.includes('产品资料原文'));
 await assert.rejects(()=>api.composeSourceDraft(sources,{...doc,content:'{{source:invented}}'}));
 await assert.rejects(()=>api.assertSourceBindings(sources,{...doc,content:doc.content.replace('希望先讨论','已运行')}));
 await assert.rejects(()=>api.assertSourceBindings(sources,{...doc,sourceBindings:doc.sourceBindings.map(b=>({...b,sha256:'0'.repeat(64)}))}));
 await assert.rejects(()=>api.assertSourceBindings(sources.map(s=>s.id==='customer'?{...s,text:s.text+'\n新版本'}:s),doc));
});
test('人工编辑只保留完整唯一的绑定，普通AI不得改绑定，全文可以重排重新选择',async()=>{
 const f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`{{source:${f[0].fragmentId}}}\n\n{{source:${f[2].fragmentId}}}`,sourceIds:['customer','product','method']},'建议先填报。');
 const changed=api.retainSourceBindings(doc,doc.content.replace('建议先填报。','建议先填写工时，再审核。'));await api.assertSourceBindings(sources,changed);assert.equal(changed.sourceBindings.length,2);
 const manual=api.retainSourceBindings(doc,doc.content.replace('希望先讨论10个项目','计划评估8个项目'));assert.equal(manual.sourceBindings.length,1);await api.assertSourceBindings(sources,manual);
 assert.throws(()=>api.assertBoundTextPreserved(doc,manual.content));
 const full=await api.composeSourceDraft(sources,{...doc,content:`{{source:${f[2].fragmentId}}}\n\n{{source:${f[0].fragmentId}}}`},'建议继续讨论。');await api.assertSourceBindings(sources,full);assert.equal(full.sourceBindings.length,2);
});
test('普通修改冻结绑定原文，建议单元仍可改；只读范围在复核中也不能扩大',async()=>{
 const r=await domain('revision'),f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`{{source:${f[0].fragmentId}}}\n\n{{source:${f[2].fragmentId}}}`,sourceIds:['customer','product','method']},'建议先填报，再审核。');
 const base={opportunityId:'opp',basis:1,purpose:'customer',documents:[doc],questions:[]},session=r.revisionSession(base,'patch',['initial']);
 const protectedUnit=session.documents[0].units.find(u=>u.text.includes('希望先讨论')),advice=session.documents[0].units.find(u=>u.text.includes('建议先填报'));assert.equal(protectedUnit.writable,false);assert.equal(advice.writable,true);
 assert.throws(()=>r.editRevision(session,{edits:[{kind:'initial',unitId:protectedUnit.id,before:protectedUnit.text,after:'目前10项目40人'}],rewrites:[],newDocuments:[],titles:[]}));
 const result=r.editRevision(session,{edits:[{kind:'initial',unitId:advice.id,before:'建议先填报，再审核。',after:'建议填报后审核。'}],rewrites:[],newDocuments:[],titles:[]});assert.equal(result.candidate.documents[0].sourceBindings.length,2);await api.assertSourceBindings(sources,result.candidate.documents[0]);
 assert.throws(()=>r.guardRevisionCorrections(result,[{kind:'initial',before:protectedUnit.text,after:'改写客户事实',reason:'测试越界'}]));
});
test('已有正确引文也不允许在来源章节自由改写事实、扩大范围或虚构系统能力',async()=>{
 const f=await api.sourceFragments(sources),draft={kind:'initial',title:'方案',content:`## 客户现状\n\n{{source:${f[0].fragmentId}}}\n\n## 能力依据\n\n{{source:${f[2].fragmentId}}}`,sourceIds:['customer','product','method']};
 for(const claim of ['现有10个项目、40位员工。','系统自动汇总工时。','本期包含财务接口。'])await assert.rejects(()=>api.composeSourceDraft(sources,{...draft,content:draft.content+'\n\n'+claim}),/来源章节/);
 const valid=await api.composeSourceDraft(sources,draft,'建议围绕资料中的流程讨论适用范围。');assert(valid.content.endsWith('建议围绕资料中的流程讨论适用范围。'));assert.equal(valid.sourceBindings.length,2);
});
test('模型只选片段，来源与当前标准由程序派生，不要求重复拼装另一套ID',async()=>{
 const f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`{{source:${f[0].fragmentId}}}\n\n{{source:${f[2].fragmentId}}}`,sourceIds:[f[0].fragmentId,f[2].fragmentId]},'建议围绕已提供资料讨论适用范围。');
 assert.deepEqual(doc.sourceIds,['customer','product','method']);await api.assertSourceBindings(sources,doc);
});
test('绑定稿允许独立改标题，但局部修订不能借章节标题插入新事实',async()=>{
 const r=await domain('revision'),f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`## 客户资料\n\n{{source:${f[0].fragmentId}}}\n\n## 产品资料\n\n{{source:${f[2].fragmentId}}}`,sourceIds:[]},'建议讨论已有流程。'),session=r.revisionSession({opportunityId:'opp',basis:1,purpose:'customer',documents:[doc],questions:[]},'patch',['initial']);
 assert.equal(r.editRevision(session,{edits:[],rewrites:[],newDocuments:[],titles:[{kind:'initial',title:'客户讨论稿'}]}).candidate.documents[0].title,'客户讨论稿');
 const heading=session.documents[0].units.find(u=>u.text.includes('## 客户资料'));assert.equal(heading.writable,false);
});
test('候选规范化首尾空白不能错置来源绑定，人工空白调整仍保留准确原文位置',async()=>{
 const lifecycle=await domain(),f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`{{source:${f[0].fragmentId}}}\n\n{{source:${f[2].fragmentId}}}`,sourceIds:[]},'建议讨论。'),padded=api.retainSourceBindings(doc,'\n\n'+doc.content+'\n');
 const state=lifecycle.createCase('opp','商机','sales',sources),candidate=lifecycle.validateCandidate(state,{opportunityId:'opp',basis:0,purpose:'customer',documents:[padded],questions:[]});
 await api.assertSourceBindings(sources,candidate.documents[0]);assert.equal(candidate.documents[0].sourceBindings[0].start,0);
 const tampered=lifecycle.validateCandidate(state,{opportunityId:'opp',basis:0,purpose:'customer',documents:[{...doc,content:doc.content.replace('希望先讨论','已经运行')}],questions:[]});assert.equal(tampered.documents[0].sourceBindings.length,2);await assert.rejects(()=>api.assertSourceBindings(sources,tampered.documents[0]));
});
test('真实编辑器引用前缀重新编码后仍保留原文绑定；不放宽正文、标点或内部空格',async()=>{
 const f=await api.sourceFragments(sources),doc=await api.composeSourceDraft(sources,{kind:'initial',title:'方案',content:`{{source:${f[0].fragmentId}}}\n\n{{source:${f[2].fragmentId}}}`,sourceIds:[]},'建议讨论。');
 const encoded=doc.content.replaceAll('\n> ','\n>  ').replace('建议讨论。','建议讨论已有流程。'),retained=api.retainSourceBindings(doc,encoded);assert.equal(retained.sourceBindings.length,2);await api.assertSourceBindings(sources,retained);
 const changed=api.retainSourceBindings(doc,encoded.replace('希望先讨论','已运行'));assert.equal(changed.sourceBindings.length,1);
 const altered=api.retainSourceBindings(doc,encoded.replaceAll('项目经理审核','项目经理 审核'));assert.equal(altered.sourceBindings.length,0);
});
