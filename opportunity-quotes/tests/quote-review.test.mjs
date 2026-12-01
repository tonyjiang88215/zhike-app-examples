import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
const { reviewAttention } = await loadDomain('src/app/quoteReview.ts');

test('核对问题保留冲突与不确定性，严格去重，不把通过项变成待办', () => {
  const result = reviewAttention({
    questions: ['请确认接口清单', '请确认上线时间'],
    checks: [
      { label: '价格', status: 'pass', detail: '沿用目录标准价', source: '目录' },
      { label: '接口', status: 'pending', detail: '请确认接口清单', source: '需求' },
      { label: '服务范围', status: 'conflict', detail: '培训范围存在冲突', source: '需求与目录' },
    ],
    matches: [{ catalogItemId: 'catalog_1', reason: '同类服务', source: '目录', uncertainty: '工作量尚未确认' }],
  });
  assert.equal(result.length, 4);
  assert.equal(result[0].status, 'conflict');
  assert.deepEqual(result.map(item => item.detail).sort(), ['培训范围存在冲突', '工作量尚未确认', '请确认上线时间', '请确认接口清单'].sort());
});

test('没有检查或只有部分通过记录时不制造整单核验结论或默认问题', () => {
  assert.deepEqual(reviewAttention({}), []);
  assert.deepEqual(reviewAttention({ checks: [{ label: '价格', status: 'pass', detail: '价格有来源', source: '目录' }] }), []);
});

test('模型精确空值词不成为待办，包含同词的真实问题和冲突仍保留', () => {
  assert.deepEqual(reviewAttention({ questions: ['无', '暂无。', '无待确认事项'] }), []);
  const result = reviewAttention({ questions: ['无需确认上线日期吗？'], checks: [{ label: '范围缺失', status: 'conflict', detail: '无', source: '需求缺失' }] });
  assert.equal(result.length, 2); assert.equal(result[0].status, 'conflict');
});
