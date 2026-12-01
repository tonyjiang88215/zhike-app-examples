import assert from 'node:assert/strict';
import test from 'node:test';
import { syncFeedback } from '../src/app/sync-feedback.ts';

test('已知错误码给出可操作文案，并把码显示出来便于对账', () => {
  const result = syncFeedback({ code: 'erp_subscription_create_invalid' });
  assert.ok(result.message.includes('创建订阅返回异常'));
  assert.ok(result.message.includes('erp_subscription_create_invalid'));
  assert.equal(result.code, 'erp_subscription_create_invalid');
});

test('码只出现在 message 里也能识别（RPC 未必保留 code 字段）', () => {
  const result = syncFeedback(new Error('Error: sync_record_scopes_missing'));
  assert.ok(result.message.includes('记录读写权限'));
  assert.equal(result.code, 'sync_record_scopes_missing');
});

test('带 ERP 业务码时一并显示，便于和企企侧核对', () => {
  const result = syncFeedback({ message: 'qiqi_business_failed', erpCode: '0104' });
  assert.ok(result.message.includes('qiqi_business_failed / 0104'));
});

test('WebHookDef 未授权时提示企企 OAuth Client 对象权限，而不是误报信封异常', () => {
  const result = syncFeedback({ message: 'qiqi_object_access_denied', erpCode: 'unknown' });
  assert.ok(result.message.includes('企企 OAuth Client'));
  assert.ok(result.message.includes('WebHookDef'));
  assert.equal(result.code, 'qiqi_object_access_denied');
});

test('未知码原样展示而不是吞掉；完全没有码时明确说明', () => {
  const unknown = syncFeedback({ code: 'some_other_code' });
  assert.ok(unknown.message.includes('some_other_code'));
  const none = syncFeedback(null);
  assert.equal(none.code, '');
  assert.ok(none.message.includes('未取得错误码'));
});

test('不回显任意异常正文', () => {
  const result = syncFeedback(new Error('secret-token-abc'));
  assert.ok(!result.message.includes('secret-token-abc'));
});
