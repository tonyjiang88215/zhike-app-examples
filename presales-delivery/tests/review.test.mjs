import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const review=await domain('document-review');
test('审稿差异能无损重构两版，保留删除、追加、相同行与长文尾部',()=>{
  const pairs=[['',''],['甲\n乙\n','甲\n丙\n'],['## 核对\n原规则\n\n待确认','## 核对\n新规则\n\n待确认'],['旧规则',''],['相同\n'.repeat(900)+'旧尾','相同\n'.repeat(900)+'新尾']];
  for(const [before,after] of pairs){const runs=review.documentDiff(before,after);assert.equal(runs.filter(r=>r.kind!=='added').flatMap(r=>r.lines).join('\n'),before);assert.equal(runs.filter(r=>r.kind!=='removed').flatMap(r=>r.lines).join('\n'),after);}
  assert(review.documentDiff('旧\n保留','新\n保留').some(r=>r.kind==='removed'&&r.lines.includes('旧')));
});
test('候选返修引用只读取当前本地草稿，不能夹带伪造快照或跨业务和旧版',()=>{
  const state={opportunityId:'opp-a',version:7,artifacts:[]};
  const candidate={opportunityId:'opp-a',basis:7,purpose:'customer',documents:[{kind:'initial',title:'顾问已改',content:'只保留已证实规则',sourceIds:['customer-a']}],questions:['日期待核对']};
  const ref={id:'draft-initial',type:'draft',label:'伪造标题',value:{opportunityId:'opp-a',basis:7,kind:'initial',content:'伪造正文'}};
  const prepared=review.prepareReviewReference(state,candidate,ref);
  assert.equal(prepared.label,'顾问已改');assert.equal(prepared.snapshot.document.content,'只保留已证实规则');assert.equal(prepared.snapshot.documents[0].content,candidate.documents[0].content);assert(!JSON.stringify(prepared).includes('伪造'));
  assert.throws(()=>review.prepareReviewReference({...state,version:8},candidate,ref));
  assert.throws(()=>review.prepareReviewReference(state,candidate,{...ref,value:{...ref.value,opportunityId:'opp-b'}}));
  assert.throws(()=>review.prepareReviewReference(state,null,ref));
});
test('正文中的真实内部标识能在送审前指出，资料标题和 metadata 引用保持可用',()=>{
  const sources=[{id:'source-123456',title:'客户回执（模拟）'}],artifacts=[{id:'doc-14-0',title:'实施蓝图'}];
  assert.deepEqual(review.internalReferences('依据《客户回执（模拟）》与《实施蓝图》。',sources,artifacts),[]);
  const found=review.internalReferences('完成见 source-123456，对照doc-14-0。',sources,artifacts);
  assert.deepEqual(found.map(r=>r.title),['客户回执（模拟）','实施蓝图']);
});

test('章节审稿保留整表上下文，只呈现改动章，前后全文均可无损重构',()=>{
  const before='# 标题\n\n## 1. 范围\n保持\n\n## 2. 遗留\n| 事项 | 责任人 |\n| --- | --- |\n| 甲 | 乙 |\n';
  const after=before.replace('2. 遗留','2. 跟进').replace('| 甲 | 乙 |','| 甲 | 丙 |')+'\n## 顾问补记\n已核对';
  const reviewResult=review.documentSectionDiff(before,after);
  assert.equal(reviewResult.changed.length,2);assert.equal(reviewResult.unchanged.length,2);
  const changed=reviewResult.changed.find(s=>s.key.startsWith('2:'));
  assert(changed.after.body.includes('| 事项 | 责任人 |\n| --- | --- |'));
  for(const [key,original] of [['before',before],['after',after]])assert.equal(reviewResult.rows.filter(r=>r[key]).sort((a,b)=>a[key].index-b[key].index).map(r=>r[key].content).join('\n'),original);
  const removed=review.documentSectionDiff(after,before);assert(removed.changed.some(r=>r.after===null));
});
