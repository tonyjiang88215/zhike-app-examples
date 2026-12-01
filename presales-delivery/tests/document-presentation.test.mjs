import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {processLayout}=await domain('document-presentation');
const {pdfDocument}=await domain('pdf-document');
function render(content){const doc={id:'draft-1',kind:'initial',title:'客户工时管理方案',content,createdAt:'2026-10-27T02:00:00Z',sourceIds:['s1','s2']};return pdfDocument({name:'客户试点',artifacts:[doc],sources:[{id:'s1',title:'客户纪要'},{id:'s2',title:'客户纪要'}]},doc).files['index.html'];}
test('Markdown强调与代码保留各自语义，列表成组并保持起始编号',()=>{
 const html=render('## 推进安排\n\n**范围未定**，*日期由双方确认*，`*原样代码*`。\n\n3. 核对范围\n4. 商定时间\n\n- 产品支持填报\n- 暂无接口依据');
 assert(html.includes('<strong>范围未定</strong>'));assert(html.includes('<em>日期由双方确认</em>'));assert(html.includes('<code>*原样代码*</code>'));
 assert(html.includes('<ol start="3">'));assert(html.includes('<li>核对范围</li>'));assert(html.includes('<li>商定时间</li>'));assert(html.includes('<ul>'));
 assert.equal((html.match(/客户纪要/g)||[]).length,1,'重复片段标题归并，不重复列资料');
});
test('SVG只表达已有流程表顺序与名称，责任和输出原文仍完整保留，普通表不生成流程',()=>{
 const content='## 关键业务流程与责任\n\n建议按以下顺序衔接。\n\n| 环节 | 参与者及主要处理 | 输出与衔接 |\n| --- | --- | --- |\n| 员工填报 | 员工按项目记录工时 | 待审核记录 |\n| 项目经理审核 | 核对本项目记录 | 审核后的记录 |\n| 运营核对 | 在经理审核后核对 | 核对意见 |';
 const html=render(content);
 assert(html.includes('<svg'));assert(html.includes('员工填报'));assert(html.includes('项目经理审核'));assert(html.includes('运营核对'));
 for(const text of ['员工按项目记录工时','待审核记录','核对本项目记录','审核后的记录','在经理审核后核对','核对意见'])assert(html.includes(text));
 assert(!html.includes('系统自动'));assert(!render(content.replace('关键业务流程与责任','产品适用条件')).includes('<svg'));
});
test('强调、流程名称中的不可信HTML与SVG不会执行；代码段不被误认成业务图',()=>{
 const html=render('## 业务流程\n\n| 环节 | 责任 |\n| --- | --- |\n| <script>alert(1)</script> | 人工判断 |\n| <svg onload="alert(2)"> | 人工复核 |');
 assert(!html.includes('<script>'));assert(!html.includes('<svg onload='));assert(html.includes('&lt;script&gt;'));
});
test('代码围栏完整保留而不执行，也不把其中的表格误生成业务图',()=>{
 const html=render('## 业务流程\n\n```mermaid\nflowchart LR\nA[填报] --> B[审核]\n```\n\n```text\n| 环节 | 责任 |\n| --- | --- |\n| 填报 | 员工 |\n| 审核 | 经理 |\n```');
 assert(html.includes('<pre class="mermaid">flowchart LR'));assert(html.includes('A[填报] --&gt; B[审核]'));assert(!html.includes('<svg'));assert(!html.includes('<table>'));
});

test('较长的六个环节名称自动换行，图框随文字增长，最后一行仍在图框内',()=>{
 const layout=processLayout({title:'流程',steps:Array.from({length:6},()=> '项目经理与运营共同核对本项目工时记录及更正说明')});
 assert(layout.nodeHeight>88);
 for(const node of layout.nodes){assert(node.lines.every(line=>Array.from(line).length*16<=layout.nodeWidth-24));assert(node.labelY+(node.lines.length-1)*20<layout.nodeHeight+10);}
});

test('原文有意跳号或重启编号时保留原编号，不按连续列表改写序号',()=>{
 const html=render('## 待讨论事项\n\n3. 项目清单\n4. 适用条件\n\n7. 合同边界\n1. 新一轮事项');
 assert(html.includes('<ol start="3">'));assert(html.includes('<ol start="7">'));assert(html.includes('<ol start="1">'));
});
