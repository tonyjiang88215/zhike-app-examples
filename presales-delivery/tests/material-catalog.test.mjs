import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {materialCatalog}=await domain('material-catalog');
const source=(id,kind='customer',extra={})=>({id,kind,title:'产品说明.pdf',text:`原文${id}`,...extra});
function attachment(id,extra={}){return source(id,'official',{title:'文档：产品说明.pdf · 片段1',inputReference:{conversationId:'chat-1',messageId:'msg-1',revisionId:'rev-1',reference:{kind:'attachment',attachmentId:'file-1',sha256:'a'.repeat(64),segmentOrdinal:1,quote:`原文${id}`,method:'copied'}},...extra});}
test('同一原件的混合用途聚合，同名不同原件、摘要和解析版本分开',()=>{
 const a=attachment('a'),b=attachment('b',{kind:'customer'}),c=attachment('c'),d=attachment('d'),e=attachment('e');
 c.inputReference.reference.attachmentId='file-2';d.inputReference.reference.sha256='b'.repeat(64);e.inputReference.revisionId='rev-2';
 const input=[a,b,c,d,e],snapshot=structuredClone(input),groups=materialCatalog(input,['b']);
 assert.equal(groups.length,4);assert.equal(groups[0].origin,'attachment');assert.equal(groups[0].title,'产品说明.pdf');
 assert.deepEqual(groups[0].sources.map(s=>s.kind),['official','customer']);assert.deepEqual(groups[0].usedSourceIds,['b']);assert.deepEqual(input,snapshot);
});
test('CRM更新保留当前稿引用旧版，排除无关历史，不把新版本变为引用',()=>{
 const record=(id,text)=>source(id,'customer',{text,recordSource:{kind:'notes',recordId:'note-1',sha256:id.padEnd(64,'a'),updatedAt:'2026-10-26T00:00:00Z'}});
 const groups=materialCatalog([record('older','无关'),record('old','原计划'),record('new','新计划')],['old']);
 assert.equal(groups.length,1);assert.equal(groups[0].origin,'crm');assert.deepEqual(groups[0].sources.map(s=>s.id),['old','new']);
 assert.deepEqual(groups[0].usedSourceIds,['old']);assert.deepEqual(groups[0].staleSourceIds,['old']);
});
test('粘贴正文与标准不冒充附件；未引用的旧标准不当成当前标准',()=>{
 const groups=materialCatalog([source('paste'),source('old-standard','method'),source('standard','method')],['paste'],'standard');
 assert.equal(groups.length,2);assert.deepEqual(groups.map(g=>g.origin),['text','reference']);assert.equal(groups[1].sources[0].id,'standard');
 assert.deepEqual(materialCatalog([source('old-standard','method'),source('standard','method')],['old-standard'],'standard').map(g=>g.sources[0].id),['old-standard','standard']);
});
test('上传的模板即使未被选为当前标准仍保留在原件清单',()=>{
 const uploaded=attachment('uploaded-template',{kind:'method'}),standard=source('active-template','method');
 const groups=materialCatalog([uploaded,standard],[],'active-template');
 assert.equal(groups.length,2);assert.equal(groups[0].origin,'attachment');assert.deepEqual(groups[0].sources,[uploaded]);assert.equal(groups[0].usedSourceIds.length,0);
});
