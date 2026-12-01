import assert from 'node:assert/strict';
import test from 'node:test';
import { mappingFeedback } from '../src/app/mapping-feedback.ts';

test('RPC 只保留 code 时，权限和并发拒绝仍是确定失败', () => {
  for (const code of ['insufficient_scope', 'link_conflict', 'precondition_failed']) {
    assert.equal(mappingFeedback({ code }).outcomeUnknown, false);
  }
});
test('网络与未知执行失败不得当成安全可重试，不回显任意异常正文', () => {
  for (const error of [null, new Error('secret token'), { code: 'server_function_outcome_unknown' }]) {
    const result = mappingFeedback(error);
    assert.equal(result.outcomeUnknown, true);
    assert.ok(!result.message.includes('secret token'));
  }
});

test('连接层的具体原因各自给出可操作文案，并回显错误码', () => {
  // 四个码的处置动作不同（找 Console / 去连接 / 重连 / 等一会），不能压成一句"连接不可用"。
  const cases = {
    connection_not_configured: 'Developer Console',
    connection_not_connected: '尚未建立',
    connection_credential_unavailable: '重新连接',
    connection_temporarily_unavailable: '稍后重试',
  };
  for (const [code, hint] of Object.entries(cases)) {
    const result = mappingFeedback({ code });
    assert.ok(result.message.includes(hint), `${code} 的文案应包含「${hint}」`);
    assert.ok(result.message.includes(code), '应回显错误码以便对账');
    assert.equal(result.outcomeUnknown, false, '连接层失败发生在写入之前，是确定性失败');
  }
  // code 也可能只出现在 message 里（RPC 未必保留 code 字段）
  assert.ok(mappingFeedback(new Error('failed: connection_credential_unavailable')).message.includes('重新连接'));
});
