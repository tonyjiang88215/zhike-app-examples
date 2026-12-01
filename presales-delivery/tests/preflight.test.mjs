import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const q=await domain('preflight');
const {presalesStandard}=await domain('presales');
const s={opportunityId:'opp',version:4,sources:[{id:'receipt',kind:'simulated',title:'培训回执',text:'两位关键用户参加培训。上线日期尚未确定。'}],artifacts:[{kind:'service',title:'服务稿',content:'两位关键用户参加培训。'},{kind:'plan',title:'实施安排',content:'上线日期待双方商定。'}],commitment:null};
const draft={opportunityId:'opp',basis:4,purpose:'acceptance',documents:[{kind:'service',title:'服务移交',content:'两位关键用户已能独立操作。\n\n上线日期待双方商定。\n顾问校订必须保留。',sourceIds:['receipt']}],questions:[]};
function input(){return {corrections:[{kind:'service',before:'两位关键用户已能独立操作。',after:'两位关键用户参加培训。',reason:'签到仅支持参与，不支持独立操作能力。'}],checks:['facts','commitments','completion','consistency'].map(topic=>({topic,note:'按当前来源和冻结承诺核对。',evidence:[{sourceId:'receipt',quote:'两位关键用户参加培训。'}]})),impacts:[{kind:'service',note:'收敛培训表述。'},{kind:'plan',note:'计划仍为未定日期，与回执一致，不改历史材料。'}],decisions:[{question:'上线日期由双方确定。',sourceId:'receipt',quote:'上线日期尚未确定。'}]};}
test('内部复核按精确片段修正，保留其余校订与结构，问题只来自客户来源',()=>{
 const out=q.finishPreflight(s,draft,input());
 assert.equal(out.candidate.documents[0].content,draft.documents[0].content.replace('已能独立操作','参加培训'));
 assert.equal(out.candidate.documents[0].sourceIds[0],'receipt');assert.equal(out.review.corrections.length,1);assert.equal(out.review.impacts[0].status,'updated');assert.equal(out.review.impacts[1].status,'historical');
 assert.equal(out.candidate.questions.length,1);assert.deepEqual(s.artifacts[0].content,'两位关键用户参加培训。');
 const removed=input();removed.corrections[0].after='';assert(q.finishPreflight(s,draft,removed).candidate.documents[0].content.endsWith('顾问校订必须保留。'));
});
test('未完成复核、伪造引文、旧版本、跨业务、未查配套稿均拒绝',()=>{
 for(const mutate of [v=>v.checks.pop(),v=>v.checks[0].evidence[0].quote='编造的证据',v=>v.impacts.pop(),v=>{v.decisions[0].sourceId='official';v.decisions[0].quote='产品可培训。';}]){
  const v=input();mutate(v);assert.throws(()=>q.finishPreflight({...s,sources:[...s.sources,{id:'official',kind:'official',text:'产品可培训。'}]},draft,v));
 }
 assert.throws(()=>q.finishPreflight({...s,version:5},draft,input()),/变化/);
 assert.throws(()=>q.finishPreflight({...s,opportunityId:'other'},draft,input()),/业务/);
 const duplicate=structuredClone(draft);duplicate.documents[0].content+='两位关键用户已能独立操作。';assert.throws(()=>q.finishPreflight(s,duplicate,input()),/唯一/);
 const bad=input();bad.corrections[0].before='已不存在';assert.throws(()=>q.finishPreflight(s,draft,bad),/唯一/);
});

test('修正后恢复为原已存稿，系统识别为未改动，无需模型猜测状态',()=>{
 const restored=draft.documents[0].content.replace('已能独立操作','参加培训');
 const state={...s,artifacts:[{...s.artifacts[0],title:draft.documents[0].title,content:restored},s.artifacts[1]]};
 const out=q.finishPreflight(state,draft,input());assert.equal(out.review.impacts[0].status,'unchanged');assert.equal(out.review.corrections.length,1);
});

test('复制错出处标识时仅用唯一连续原文恢复，不模糊匹配、不跨来源或跨业务找证据',()=>{
 const v=input();v.checks[0].evidence[0].sourceId='wrong-id';
 assert.equal(q.finishPreflight(s,draft,v).review.checks[0].evidence[0].sourceId,'receipt');
 const ambiguous={...s,sources:[...s.sources,{...s.sources[0],id:'another'}]};assert.throws(()=>q.finishPreflight(ambiguous,draft,v),/facts/);
 const missing=input();missing.checks[2].evidence[0]={sourceId:'wrong-id',quote:'只有旧工作稿写过。'};assert.throws(()=>q.finishPreflight(s,draft,missing),/completion/);
});

test('全文与依据均沿用时无需重复保存；实际编辑、来源或范围/结果依据变化仍须保存',()=>{
 const state={...s,requirements:[],results:{},artifacts:[{...draft.documents[0],requirementsKey:'[]',resultKey:'{}'}]};
 assert.equal(q.candidateNeedsSave(state,draft),false);
 for(const change of [v=>v.documents[0].content+='补充',v=>v.documents[0].sourceIds.push('new'),v=>v.changes={results:[{kind:'training',text:'新回执',sourceId:'receipt',evidence:'两位关键用户参加培训。'}]}]){const c=structuredClone(draft);change(c);assert.equal(q.candidateNeedsSave(state,c),true);}
 assert.equal(q.candidateNeedsSave({...state,results:{training:{text:'新结果'}}},draft),true);
 assert.equal(q.candidateNeedsSave({...state,requirements:[{id:'new'}]},draft),true);
});

test('售前复核使用真实产品能力和结构标准，不迫使模型换成客户原文；模板不证明事实或完成',()=>{
 const product={id:'product',kind:'official',title:'产品文档',text:'支持员工填报工时和项目经理审核。未承诺自动汇总。'},standard={id:'standard',kind:'method',title:'写作标准',text:'分别写客户现状、产品匹配与建议流程。'};
 const state={...s,sources:[...s.sources,presalesStandard,product,standard]},checks=input().checks;
 checks.find(c=>c.topic==='facts').evidence=[{sourceId:product.id,quote:'支持员工填报工时和项目经理审核。'}];
 checks.find(c=>c.topic==='commitments').evidence=[{sourceId:product.id,quote:'未承诺自动汇总。'}];
 checks.find(c=>c.topic==='consistency').evidence=[{sourceId:standard.id,quote:standard.text}];
 const accepted=q.reviewChecks(state,checks);assert.equal(accepted.find(c=>c.topic==='commitments').evidence[0].sourceId,'product');assert.equal(accepted.find(c=>c.topic==='consistency').evidence[0].sourceId,'standard');
 for(const topic of ['facts','commitments','completion']){const bad=structuredClone(checks);bad.find(c=>c.topic===topic).evidence=[{sourceId:standard.id,quote:standard.text}];assert.throws(()=>q.reviewChecks(state,bad));}
 assert.throws(()=>q.reviewDecisions(state,[{question:'额外开展验证？',sourceId:product.id,quote:product.text}]));
 assert.throws(()=>q.reviewChecks({...state,sources:state.sources.filter(s=>s.id!==presalesStandard.id)},checks),'旧流程客户承诺保护不能被放宽');
});
test('相同正文建立或取消来源绑定也需要保存准确版本，不把元数据变化判作无改动',()=>{
 const state={...s,requirements:[],results:{},artifacts:[{...draft.documents[0],requirementsKey:'[]',resultKey:'{}'}]},changed=structuredClone(draft);changed.documents[0].sourceBindings=[];
 assert.equal(q.candidateNeedsSave(state,changed),true);
});

test('复核容忍引号与不换行空格差异，保存来源原句，实质改写和歧义仍拒绝',()=>{
 const source={id:'product-curly',kind:'official',title:'产品原文',text:'模拟产品“星禾平台”提供批次追溯。仅支持 2\u00a0个仓库，未承诺交期。'};
 const state={...s,sources:[...s.sources,presalesStandard,source]};
 assert.deepEqual(q.reviewEvidence(state,{sourceId:source.id,quote:'模拟产品"星禾平台"提供批次追溯。'},false,'facts核对',['official']),{sourceId:source.id,quote:'模拟产品“星禾平台”提供批次追溯。'});
 assert.equal(q.reviewEvidence(state,{sourceId:source.id,quote:'仅支持 2 个仓库，未承诺交期。'},false,'facts核对',['official']).quote,'仅支持 2\u00a0个仓库，未承诺交期。');
 for(const quote of ['支持 3 个仓库','已承诺交期。','“其他平台”提供批次追溯。'])assert.throws(()=>q.reviewEvidence(state,{sourceId:source.id,quote},false,'facts核对',['official']));
 const ambiguous={...state,sources:state.sources.map(row=>row.id===source.id?{...row,text:'“星禾平台”与「星禾平台」及“星禾平台”'}:row)};
 assert.throws(()=>q.reviewEvidence(ambiguous,{sourceId:source.id,quote:'"星禾平台"'},false,'facts核对',['official']));
 assert.equal(q.reviewEvidence(state,{sourceId:source.id,quote:source.text},false,'facts核对',['official']).sourceId,source.id);
 assert.throws(()=>q.reviewEvidence(state,{sourceId:source.id,quote:source.text},false,'completion核对',['customer']),/允许/);
});
