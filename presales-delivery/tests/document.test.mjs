import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {documentBlocks,documentHtml}=await domain('document');
test('业务成果保留标题、业务矩阵和列表；导出将原始 HTML 当作文本',()=>{
  const content='## 业务流程\n| 角色 | 核对点 |\n| --- | --- |\n| 顾问 | **成本口径** |\n- 待客户核对\n<script>alert(1)</script>';
  const blocks=documentBlocks(content);assert.equal(blocks[0].kind,'heading');assert.equal(blocks[1].rows[1][0],'顾问');assert.equal(blocks[2].kind,'item');
  const html=documentHtml('方案 <img src=x>',content,['客户纪要']);
  assert(html.includes('<table>'));assert(html.includes('<strong>成本口径</strong>'));assert(html.includes('&lt;script&gt;'));
  assert(!html.includes('<script>'));assert(!html.includes('<img'));assert(html.includes("default-src 'none'"));
});
test('来源原文以引用块呈现，移除Markdown语法但保留完整业务原句与安全转义',()=>{
 const content='> 客户资料原文｜需求纪要\n> 希望讨论10个项目；日期未确认。\n\n建议继续讨论。',blocks=documentBlocks(content);
 assert.equal(blocks[0].kind,'quote');assert.equal(blocks[0].text,'客户资料原文｜需求纪要\n希望讨论10个项目；日期未确认。');const html=documentHtml('方案',content,[]);assert(html.includes('<blockquote>'));assert(!html.includes('&gt; 希望'));
});
