import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {evidenceCatalog,evidencePage,resolveEvidence,DocumentEvidenceError}=await domain('document-edit-evidence');
const state={version:7,sources:[{id:'customer-a',title:'客户纪要',kind:'customer',text:'培训状态未登记。\n\n'+('很长的原文😀。'.repeat(400))},{id:'method',title:'方法',kind:'method',text:'建议分批试点。'}],artifacts:[{id:'draft-a',kind:'plan',title:'旧实施稿',content:'培训已完成。'}]};
test('按编号分页无损重建来源，页内文本有界，版本变化后编号失效',()=>{
 const catalog=evidenceCatalog(state),seen=[];let cursor=0;
 do{const page=evidencePage(catalog,cursor);seen.push(...page.references);cursor=page.nextCursor;}while(cursor!==undefined);
 assert.equal(seen.filter(r=>r.sourceId==='customer-a').map(r=>r.text).join(''),state.sources[0].text);
 assert(seen.every(r=>r.text.length<=1000));assert.equal(new Set(seen.map(r=>r.evidenceId)).size,seen.length);
 const ref=seen[0];assert.deepEqual(resolveEvidence(catalog,seen.map(r=>r.evidenceId),[ref.evidenceId],'completion','checks.0'),[{sourceId:'customer-a',quote:ref.text}]);
 assert.throws(()=>resolveEvidence(evidenceCatalog({...state,version:8}),[ref.evidenceId],[ref.evidenceId],'facts','checks.0'),DocumentEvidenceError);
});
test('未读取、伪造、跨用途引用均拒绝；旧文书仅能支持一致性',()=>{
 const catalog=evidenceCatalog(state),material=catalog.find(r=>r.role==='material'),method=catalog.find(r=>r.role==='method');
 assert.throws(()=>resolveEvidence(catalog,[],[material.evidenceId],'consistency','checks.0'),e=>e.field==='checks.0.evidenceIds');
 assert.throws(()=>resolveEvidence(catalog,catalog.map(r=>r.evidenceId),['made-up'],'facts','checks.0'),DocumentEvidenceError);
 assert.throws(()=>resolveEvidence(catalog,[material.evidenceId],[material.evidenceId],'completion','checks.0'),DocumentEvidenceError);
 assert.throws(()=>resolveEvidence(catalog,[method.evidenceId],[method.evidenceId],'commitments','checks.0'),DocumentEvidenceError);
 assert.equal(resolveEvidence(catalog,[material.evidenceId],[material.evidenceId],'consistency','checks.0')[0].quote,'培训已完成。');
});
