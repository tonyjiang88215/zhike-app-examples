import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
const { quoteTextDifference, quoteTextReview } = await loadDomain('src/app/quoteTextDifference.ts');
const restore = (parts, side) => parts.filter(part => part.kind !== (side === 'before' ? 'add' : 'remove')).map(part => part.text).join('');
test('中英文多处调整保留共同上下文，差异可无损恢复两侧商业原文', () => {
  for (const [before, after] of [
    ['现场交付；包括培训；两批上线。', '远程交付；不含培训；两批上线。'],
    ['SAP ERP delivery: 6 days, 30% upfront.', 'SAP ERP delivery: 4 days, 30% upfront.'],
    ['', '新增服务😀\n远程交付'], ['清空本段', ''], ['不变', '不变'],
    ['原约定\n'.repeat(3000) + '本期培训', '原约定\n'.repeat(3000) + '不含培训'],
    ['甲'.repeat(12000), '乙'.repeat(12000)],
  ]) {
    const parts = quoteTextDifference(before, after);
    assert.equal(restore(parts, 'before'), before); assert.equal(restore(parts, 'after'), after);
  }
  const parts = quoteTextDifference('现场交付；包括培训；两批上线。', '远程交付；不含培训；两批上线。');
  assert.ok(parts.some(part => part.kind === 'same' && part.text.includes('交付；')));
  assert.ok(parts.some(part => part.kind === 'same' && part.text.includes('培训；两批上线。')));
});

test('长段落改写上下对比，长文局部微调保持原位，两侧完整文字始终可恢复', () => {
  const before = '现场实施由顾问驻场开展，每个阶段先完成配置，再集中培训并提交验收材料。'.repeat(8);
  const after = '改为远程交付，先确认接口范围与测试账号，完成联调后分批上线；客户安排内部培训。'.repeat(8);
  for (const [left, right, layout] of [
    ['现场交付', '远程交付', 'inline'],
    [before, after, 'stacked'],
    [before, before.replace('现场', '远程'), 'inline'],
    ['', after, 'inline'], [before, '', 'inline'],
    ['甲'.repeat(12000), '乙'.repeat(12000), 'stacked'],
  ]) {
    const review = quoteTextReview(left, right);
    assert.equal(review.layout, layout);
    assert.equal(restore(review.parts, 'before'), left);
    assert.equal(restore(review.parts, 'after'), right);
  }
});
