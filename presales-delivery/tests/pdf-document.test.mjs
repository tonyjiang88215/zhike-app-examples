import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const {pdfDocument}=await domain('pdf-document');
test('Mermaid 保留转义源码交给可信渲染器，普通代码仍按代码排版，源文不变',()=>{
 const content='```mermaid\nflowchart LR\n A[需求确认] --> B[试点待确认]\n```\n\n```js\nconst total = 50;\n```';
 const doc={id:'diagram-v1',kind:'plan',title:'图表联验',content,createdAt:'2026-10-28T00:00:00Z',sourceIds:[],basis:1};
 const output=pdfDocument({name:'合成客户',artifacts:[doc],sources:[]},doc);
 assert.match(output.files['index.html'],/<pre class="mermaid">flowchart LR\n A\[需求确认\] --&gt; B\[试点待确认\]<\/pre>/);
 assert.match(output.files['index.html'],/<pre><code>const total = 50;<\/code><\/pre>/);
 assert.equal(doc.content,content);
 const tildes=pdfDocument({name:'合成客户',artifacts:[doc],sources:[]},{...doc,content:'~~~~mermaid\nflowchart LR\n A --> B\n~~~~'});
 assert.match(tildes.files['index.html'],/<pre class="mermaid">flowchart LR\n A --&gt; B<\/pre>/);
});
test('定稿编译只排版，金额、待确认、角色及表格单元格原文保持，原始HTML不执行',()=>{
 const content='## 实施安排\n\n培训日期待双方确认；验收尚未确认。\n\n| 项目 | 内容 |\n| --- | --- |\n| 模拟费用 | **53,000 元** |\n| 协调人 | 实施顾问 |\n\n- 保留原范围，不新增客户任务。\n\n1. 先确认流程。\n2. 再安排培训。\n\n<script>alert("x")</script>';
 const doc={id:'doc-2-0',kind:'plan',title:'实施安排（模拟）',content,createdAt:'2026-10-25T08:00:00Z',sourceIds:['source'],basis:1};
 const state={name:'海岳（模拟）',artifacts:[doc],sources:[{id:'source',title:'客户纪要（模拟）'}]};
 const before=structuredClone({state,doc}),output=pdfDocument(state,doc);
 assert.equal(output.files['index.html'],pdfDocument(state,doc).files['index.html']);
 for(const text of ['培训日期待双方确认；验收尚未确认。','53,000 元','实施顾问','保留原范围，不新增客户任务。'])assert(output.files['index.html'].includes(text));
 assert(output.files['index.html'].includes('<thead>'));assert(output.files['index.html'].includes('<tbody>'));
 assert(output.files['index.html'].includes('<ol start="1">'));assert(output.files['index.html'].includes('<li>先确认流程。</li>'));assert(output.files['index.html'].includes('<li>再安排培训。</li>'));
 assert(!output.files['index.html'].includes('<script>'));assert(output.files['index.html'].includes('&lt;script&gt;'));
 assert.deepEqual({state,doc},before);assert.equal(output.version,1);
 assert(output.files['print.css'].includes('table-header-group'));
});
