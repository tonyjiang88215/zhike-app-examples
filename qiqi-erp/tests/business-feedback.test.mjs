import assert from 'node:assert/strict';
import test from 'node:test';
import { businessFeedback } from '../src/app/business-feedback.ts';

test('未映射人员的错误明确指向 App 人员映射设置', () => {
  const message = businessFeedback(Object.assign(new Error('personnel_mapping_missing'), {
    code: 'personnel_mapping_missing',
  }));
  assert.match(message, /当前智客账号尚未绑定企企人员/);
  assert.match(message, /设置 → Apps → 企企 ERP → 设置 → 人员映射/);
});

test('未知但稳定的业务错误码保留在通用提示中便于排查', () => {
  const message = businessFeedback(Object.assign(new Error('qiqi_future_error'), {
    code: 'qiqi_future_error',
  }));
  assert.match(message, /App 日志/);
  assert.match(message, /qiqi_future_error/);
});
