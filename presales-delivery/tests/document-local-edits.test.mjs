import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {applyDocumentEdits}=await domain('document-local-edits');
test('冻结原文同时应用补丁，保留其余责任、条件、格式和金额',()=>{
 const original='顾问先确认流程，再配置。\n\n培训由双方确认；服务费 **53,000元**。';
 const result=applyDocumentEdits(original,[{before:'先确认流程',after:'确认流程后'},{before:'培训由双方确认',after:'培训日期由双方确认'}]);
 assert.equal(result.content,'顾问确认流程后，再配置。\n\n培训日期由双方确认；服务费 **53,000元**。');
 assert.deepEqual(result.ranges,result.edits.map(e=>({from:e.from,to:e.to})));
 assert.equal(original.slice(result.edits[0].to,result.edits[1].from),'，再配置。\n\n');
});
test('歧义、重叠、范围外及链式定位均拒绝，避免模糊替换和位置漂移',()=>{
 for(const [original,edits] of [
  ['甲甲',[{before:'甲',after:'乙'}]],['aaa',[{before:'aa',after:'b'}]],
  ['先确认后配置',[{before:'先确认',after:'确认'},{before:'确认后',after:'后'}]],
  ['原句',[{before:'其他章节',after:'新句'}]],
  ['甲句',[{before:'甲句',after:'乙句'},{before:'乙句',after:'丙句'}]],
  ['甲句',[{before:'',after:'插入'}]],
 ])assert.throws(()=>applyDocumentEdits(original,edits));
});
test('复核只能纠正或撤回首次触及范围，不能加入其他修改',()=>{
 const original='项目经理确认流程。培训日期待双方确认。';
 const first=applyDocumentEdits(original,[{before:'确认流程',after:'组织流程确认'}]);
 assert.equal(applyDocumentEdits(original,[{before:'确认流程',after:'配合确认流程'}],first.ranges).content,'项目经理配合确认流程。培训日期待双方确认。');
 assert.equal(applyDocumentEdits(original,[],first.ranges).content,original);
 assert.throws(()=>applyDocumentEdits(original,[{before:'培训日期待双方确认',after:'培训已确认'}],first.ranges),e=>e.code==='edit_scope_expanded');
});
test('无需修改可返回空补丁，中文和emoji不影响未触及文字',()=>{
 const original='📋 培训日期待双方确认；验收尚未确认。';
 assert.deepEqual(applyDocumentEdits(original,[]),{content:original,edits:[],ranges:[]});
 assert.equal(applyDocumentEdits(original,[{before:'培训日期',after:'培训时间'}]).content,'📋 培训时间待双方确认；验收尚未确认。');
});
test('原样补丁不授予后续改动权限，避免用假修改扩张复核范围',()=>{
 const original='培训日期待双方确认；验收尚未确认。';
 const first=applyDocumentEdits(original,[{before:original,after:original}]);
 assert.deepEqual(first,{content:original,edits:[],ranges:[]});
 assert.throws(()=>applyDocumentEdits(original,[{before:'验收尚未确认',after:'验收通过'}],first.ranges),e=>e.code==='edit_scope_expanded');
});
