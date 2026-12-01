import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeErpError } from '../src/server/erp-error.ts';
test('保留业务错误字段并排除数据和凭据', () => {
  assert.deepEqual(summarizeErpError([{ code: 'invalid_owner', message: '负责人不存在', data: { customer: 'private' }, token: 'secret' }], 'secret'),
    [{ code: 'invalid_owner', message: '负责人不存在' }]);
  const error = summarizeErpError({ message: 'secret Bearer abc https://example.com/private' }, 'secret');
  assert.equal(error.message, '[redacted] Bearer [redacted] [url]');
});
test('限制错误数量及长度，兼容字符串错误', () => {
  assert.equal(summarizeErpError(Array(10).fill('失败'), '').length, 5);
  assert.equal(summarizeErpError('a'.repeat(1000), '').length, 800);
});
test('认不出的错误形状也要留下证据，而不是只回一个 unrecognized_error', () => {
  // 回归：曾经这里只返回 {kind:'unrecognized_error'}，第三方业务错误被压缩成一个字符串，
  // 排查时只能靠猜。现在必须带上键名与去敏样本。
  const result = summarizeErpError({ data: { list: [] }, success: false, verifyToken: 'secret-value' }, '');
  assert.equal(result.kind, 'unrecognized_error');
  assert.deepEqual(result.keys, ['data', 'success', 'verifyToken']);
  assert.ok(result.sample.includes('success'), '样本应含响应内容以便定位');
  assert.ok(!result.sample.includes('secret-value'), '样本里的 verifyToken 值必须被抹掉');
});
