import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ entryPoints: ['src/app/pages/project-workbench/delivery.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { stageTiming } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const stage = { id: 's1', name: '蓝图', plannedStart: '2026-10-01', plannedFinish: '2026-10-10', actualFinish: null, done: false, status: 'TaskStatus.inProgress' };

test('阶段逾期按业务日期自然日计算，到期当日不逾期，状态未知不判定延期', () => {
  assert.equal(stageTiming(stage, '2026-10-16').days, 6);
  assert.equal(stageTiming(stage, '2026-10-16').kind, 'overdue');
  assert.notEqual(stageTiming(stage, '2026-10-10').kind, 'overdue');
  assert.equal(stageTiming({ ...stage, done: null }, '2026-10-16').kind, 'unknown');
  assert.equal(stageTiming({ ...stage, plannedFinish: null }, '2026-10-16').days, null);
  assert.equal(stageTiming(stage, '2026-10-16').delayEnd, '2026-10-16');
});

test('晚完成的逾期段止于实际完成日，缺少或未来完成日不能累加到今天', () => {
  const done = { ...stage, done: true, actualFinish: '2026-10-13' };
  assert.equal(stageTiming(done, '2026-10-16').kind, 'late_complete');
  assert.equal(stageTiming(done, '2026-10-16').days, 3);
  assert.equal(stageTiming(done, '2026-10-16').delayEnd, '2026-10-13');
  assert.equal(stageTiming({ ...done, actualFinish: null }, '2026-10-16').delayEnd, null);
  assert.equal(stageTiming({ ...done, actualFinish: '2026-10-18' }, '2026-10-16').delayEnd, null);
  assert.equal(stageTiming({ ...done, actualFinish: '2026-10-09' }, '2026-10-16').days, 0);
});
