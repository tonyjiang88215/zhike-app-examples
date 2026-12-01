import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDomain } from './helpers/domain.mjs';
const { formatUnitPrice } = await loadDomain('src/app/quoteDisplay.ts');

test('单价展示按币种主单位分组，不误当分值或截断四位小数', () => {
  assert.equal(formatUnitPrice('2800', 'CNY'), '¥2,800.00');
  assert.equal(formatUnitPrice('0.0125', 'CNY'), '¥0.0125');
  assert.equal(formatUnitPrice('12345678.9', 'USD'), '$12,345,678.90');
  assert.equal(formatUnitPrice('0', 'USD'), '$0.00');
});

test('未完成或非法单价保留原文，不伪造可用金额', () => {
  for (const value of ['', '12.', '-1', '1e3', '0.12345']) assert.equal(formatUnitPrice(value, 'CNY'), value);
});
