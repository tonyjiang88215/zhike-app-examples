import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {documentBlocks,documentHtml}=await domain('document');
test('共享编辑器输出的 Markdown hard break 在阅读及导出中不显示转义符',()=>{
 const content='范围已核对。\\\n 下一步待确认。\n\n末尾反斜线\\';
 assert.deepEqual(documentBlocks(content).map(b=>b.text),['范围已核对。','下一步待确认。','末尾反斜线\\']);
 assert(!documentHtml('工作稿',content,[]).includes('范围已核对。\\'));
});
