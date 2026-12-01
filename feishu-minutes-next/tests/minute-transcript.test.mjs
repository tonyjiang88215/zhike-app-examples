import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeMinuteTranscript } from '../src/server/minute-transcript.ts';

test('真实失败原文整理为单条完整发言，不丢说话人、毫秒和正文', () => {
  const text = '2026-11-20 13:11:17 CST|2分钟 6秒\n\n关键词:\n\n\n郭俊 00:01:14.274 \n销售准备资料，项目同事整理验收清单。以上多为虚构测试内容。';
  assert.equal(normalizeMinuteTranscript(text),
    '2026-11-20 13:11:17 CST|2分钟 6秒\n\n转写正文：\n郭俊（00:01:14.274）：销售准备资料，项目同事整理验收清单。以上多为虚构测试内容。');
});

test('多发言人和换行保留完整顺序、关键词与后续正文，重复整理不改变字节', () => {
  const text = '\ufeff2026-11-20 13:11:17 CST|2分钟 6秒\r\n关键词：交付、验收\r\n\r\n\r\n说话人 1 00:00:01.040\r\n\r\n第一段。\r\n后续正文仍需保留。\r\n\r\n王老师 00:00:02\r\n好的。\r\n';
  const expected = '2026-11-20 13:11:17 CST|2分钟 6秒\n关键词：交付、验收\n\n转写正文：\n说话人 1（00:00:01.040）：第一段。\n后续正文仍需保留。\n\n王老师（00:00:02）：好的。';
  assert.equal(normalizeMinuteTranscript(text), expected);
  assert.equal(normalizeMinuteTranscript(expected), expected);
});

test('单字发言正常整理，不以字数作门槛', () => {
  assert.equal(normalizeMinuteTranscript('郭俊 00:00:01\n好'), '转写正文：\n郭俊（00:00:01）：好');
});

test('未知格式、只有标签而无正文和空导出原样保留，不猜测、不误删', () => {
  for (const text of ['这是一句没有说话人的短文本。\r\n', '郭俊 00:00:01\n\n',
    '00:00:01\n没有说话人的正文', '关键词:\n\n', '', '郭俊 00:99:00\n正文']) {
    assert.equal(normalizeMinuteTranscript(text), text);
  }
});

test('连续说话人标签不吞掉前一条未知内容', () => {
  assert.equal(normalizeMinuteTranscript('甲 00:00:01\n\n乙 00:00:02\n同意。'),
    '甲 00:00:01\n\n转写正文：\n乙（00:00:02）：同意。');
});

test('整理后的正文包含时间或标签示例时，重放不把正文再解释为新发言人', () => {
  const text = '郭俊 00:00:01\n请核对时间 00:00:02\n示例 00:00:03\n保留此行。';
  const result = normalizeMinuteTranscript(text);
  assert.equal(normalizeMinuteTranscript(result), result);
  assert.ok(result.includes('请核对时间 00:00:02'));
  assert.ok(result.includes('保留此行。'));
});
