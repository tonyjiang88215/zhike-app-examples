import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {normalizeDocumentOutput}=await domain('document-edit-output');
test('选段外包络完全不变时只提取选段，外部也变化时拒绝，不做模糊定位',()=>{
 const request={scope:'selection',operation:'replace',content:'旧句。',context:'# 原标题\n\n旧句。\n\n原尾段。'};
 assert.equal(normalizeDocumentOutput(request,'# 原标题\n\n新句。\n\n原尾段。'),'新句。');
 assert.throws(()=>normalizeDocumentOutput(request,'# 原标题\n\n新句。\n\n改了尾段。'),e=>e.code==='scope_mismatch');
 assert.equal(normalizeDocumentOutput(request,'直接的新句。'),'直接的新句。');
});
test('下方补写只移除完全一致的旧块前缀，不把旧块再次插入；全文保持完整能力',()=>{
 const request={scope:'blocks',operation:'insertBelow',content:'## 原章节\n\n原正文。',context:'## 原章节\n\n原正文。'};
 assert.equal(normalizeDocumentOutput(request,request.content+'\n\n建议的新段落。'),'建议的新段落。');
 assert.throws(()=>normalizeDocumentOutput(request,request.content),e=>e.code==='empty_insertion');
 assert.equal(normalizeDocumentOutput({...request,scope:'document',operation:'replace'},'# 任意新结构\n\n完整新稿。'),'# 任意新结构\n\n完整新稿。');
});
