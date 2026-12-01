import test from 'node:test';
import assert from 'node:assert/strict';
import {formatReportProse} from '../src/shared/operating-report-prose.ts';

const plain=value=>value.replace(/\*\*/g,'').replace(/^[-*] /gm,'').replace(/\s/g,'');
const dense='41个项目的已知正毛利1708万元，亏损拖累1376万元，抵消率80.57%，主要正贡献和亏损均集中于少数项目。庚坊项目毛利1374万元，ERP进度69%，交付与结算条件仍需要依据原文分别核对。拓卒普开发报表毛利为-1362万元，但当前接口未提供互斥会计归集明细，不能据此确认亏损原因。管理者应先确认主要项目的具体业务条件，再决定资源安排；不同证据下的处理选择需要保留，不能用背景信息直接推导项目原因。';

test('长篇判断转为短段与要点，所有文字和数值保留，不生成新判断',()=>{
 const result=formatReportProse(dense,'analysis');
 assert.equal(plain(result),plain(dense));
 assert.ok(result.split('\n').some(line=>line.startsWith('- ')));
 assert.ok(result.includes('**1708万元**')||result.includes('**41个**'));
 assert.ok(!result.includes('> '));
 assert.ok(result.split('\n\n').every(part=>part.length<dense.length));
 assert.equal(formatReportProse(result,'analysis'),result);
});
test('摘要按并列要点呈现；没有句间边界的长句不硬切、不丢字',()=>{
 const result=formatReportProse(dense,'overview');
 assert.equal(plain(result),plain(dense));
 assert.ok(result.startsWith('- '));
 const value='客户事项尚需核对'.repeat(30);
 assert.equal(plain(formatReportProse(value,'analysis')),value);
});
test('已有列表、强调、引文与引用内的句号不被拆碎或改写',()=>{
 const structured='**经营影响**\n\n- 正贡献集中于关键项目。\n- 未知金额不补零。\n\n> 客户说：“先核对范围。然后讨论付款。”';
 assert.equal(formatReportProse(structured,'analysis'),structured);
 const quote='客户记录写道：“先核对范围。然后讨论付款。”这不是已经完成的执行证据。'+dense;
 const result=formatReportProse(quote,'analysis');
 assert.equal(plain(result),plain(quote));
 assert.ok(result.includes('“先核对范围。然后讨论付款。”'));
});
test('短正文不强制套列表；HTML与URL保持文本，不插入可执行标记或伪造引用',()=>{
 const value='等待核对客户资料。<img src=x onerror=alert(1)> https://example.com/a';
 assert.equal(formatReportProse(value,'analysis'),value);
});

test('大量短句排版仍在既有语义body容量内，不膨胀为几百个列表项',()=>{
 const value='金额需核对。'.repeat(290);
 const result=formatReportProse(value,'analysis');
 assert.equal(plain(result),plain(value));
 assert.ok(result.length<=2000);
 assert.ok(result.split('\n').filter(line=>line.startsWith('- ')).length<25);
});
