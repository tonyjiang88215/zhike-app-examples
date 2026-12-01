import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ entryPoints: ['src/app/pages/project-workbench/timeline.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { projectTimeline, moveTimelineFocus } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const stage = { plannedStart: '2026-10-05', plannedFinish: '2026-10-15', actualFinish: null, done: false };
const project = { plannedStart: '2026-09-01', plannedFinish: '2026-11-30', stages: { status: 'ready', data: [stage] } };

const windowOutput = await build({ entryPoints: ['src/app/pages/project-workbench/timeline-window.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { timelineOverview, timelineDays, timelineDate, moveTimelineWindow, resizeTimelineWindow, validTimelineDate } = await import(`data:text/javascript;base64,${Buffer.from(windowOutput.outputFiles[0].text).toString('base64')}`);

test('总览覆盖跨年项目，平移选区后10月进入11月，触及边界保持天数', () => {
  const p = { ...project, plannedStart: '2026-07-01', plannedFinish: '2027-06-30' };
  const october = { start: '2026-10-01', finish: '2026-10-31' };
  const bounds = timelineOverview([p], '2026-10-18', '2026-10-18', october);
  assert.ok(bounds.start < p.plannedStart); assert.ok(bounds.finish > p.plannedFinish);
  assert.deepEqual(moveTimelineWindow(october, 31, bounds), { start: '2026-11-01', finish: '2026-12-01' });
  const edge = moveTimelineWindow(october, 10000, bounds);
  assert.equal(edge.finish, bounds.finish); assert.equal(timelineDays(edge), 31);
  assert.equal(moveTimelineWindow(october, -10000, bounds).start, bounds.start);
  assert.equal(timelineDate('2024-02-28', 2), '2024-03-01');
});

test('调整选区边界不能倒置或越出总览，非法URL日期不恢复', () => {
  const window = { start: '2026-10-01', finish: '2026-10-31' };
  const bounds = { start: '2026-01-01', finish: '2027-12-31' };
  assert.deepEqual(resizeTimelineWindow(window, 'start', '2026-11-01', bounds), { start: '2026-10-31', finish: '2026-10-31' });
  assert.equal(resizeTimelineWindow(window, 'finish', '2028-01-01', bounds).finish, bounds.finish);
  assert.equal(validTimelineDate('2026-02-31'), false); assert.equal(validTimelineDate('2024-02-29'), true);
  const custom = projectTimeline('month', '2026-10-01', [], '2026-10-18', { window: { start: '2026-10-20', finish: '2026-11-15' } });
  assert.deepEqual([custom.start, custom.finish, custom.days], ['2026-10-20', '2026-11-15', 27]);
});

test('周/月/季度/年改变真实日历范围，刻度对齐日期而非百分比加宽', () => {
  const week = projectTimeline('week', '2026-10-16', [project], '2026-10-16');
  const month = projectTimeline('month', '2026-10-16', [project], '2026-10-16');
  const quarter = projectTimeline('quarter', '2026-10-16', [project], '2026-10-16');
  const year = projectTimeline('year', '2026-10-16', [project], '2026-10-16');
  assert.deepEqual([week.start, week.finish], ['2026-10-12', '2026-10-18']);
  assert.deepEqual([month.start, month.finish], ['2026-10-01', '2026-10-31']);
  assert.deepEqual([quarter.start, quarter.finish], ['2026-10-01', '2026-12-31']);
  assert.deepEqual([year.start, year.finish], ['2026-10-01', '2027-09-30']);
  assert.equal(week.ticks.length, 7); assert.equal(week.weekends.length, 2);
  assert.equal(year.ticks.length, 12);
  assert.ok(month.point('2026-10-16') > quarter.point('2026-10-16'));
  assert.ok(month.bands.every(b => b.label.includes('2026')));
  const november = projectTimeline('quarter', '2026-11-16', [project], '2026-11-16');
  assert.deepEqual([november.start, november.finish], ['2026-11-01', '2027-01-31']);
});

test('周期移动使用真实月末、闰年及跨年日期', () => {
  assert.equal(moveTimelineFocus('2026-01-31', 'month', 1), '2026-02-28');
  assert.equal(moveTimelineFocus('2024-02-29', 'year', 1), '2025-02-28');
  assert.equal(moveTimelineFocus('2026-10-16', 'quarter', 1), '2027-01-16');
  assert.equal(moveTimelineFocus('2026-10-16', 'week', -1), '2026-10-09');
  assert.equal(projectTimeline('month', '2024-02-17', [], '2024-02-17').finish, '2024-02-29');
});

test('跨视窗区间裁剪，视窗外结束点不伪装成边缘里程碑，未知日期不生成跨度', () => {
  const range = projectTimeline('month', '2026-10-16', [project], '2026-10-16');
  assert.equal(range.point('2026-09-30'), null);
  assert.equal(range.point('2026-11-01'), null);
  assert.equal(range.point(null), null);
  assert.equal(range.interval(null, '2026-10-15'), null);
  assert.equal(range.interval('2026-10-19', '2026-10-10'), null);
  assert.equal(range.interval('2026-11-01', '2026-11-15'), null);
  const interval = range.interval('2026-09-01', '2026-11-30');
  assert.equal(interval.clippedStart, true); assert.equal(interval.clippedFinish, true);
  assert.equal(interval.left, 0); assert.equal(interval.width, 100);
});

test('适应项目包含根计划、阶段及可信实际完成日期，刻度数量有界', () => {
  const fit = projectTimeline('fit', '2026-10-16', [project], '2026-10-16');
  assert.ok(fit.point('2026-09-01') >= 0); assert.ok(fit.point('2026-11-30') < 100);
  const futureActual = { ...project, stages: { status: 'ready', data: [{ ...stage, done: true, actualFinish: '2099-01-01' }] } };
  assert.equal(projectTimeline('fit', '2026-10-16', [futureActual], '2026-10-16').finish, fit.finish);
  const long = projectTimeline('fit', '2026-10-16', [{ ...project, plannedStart: '2000-01-01', plannedFinish: '2099-12-31' }], '2026-10-16');
  assert.ok(long.ticks.length <= 32); assert.ok(long.bands.length <= 16);
});

test('计划全貌对齐完整月带，阶段结束日计入条长，同日计划不伪造里程碑', () => {
  const november = { ...project, plannedStart: '2025-11-01', plannedFinish: '2025-11-30', stages: { status: 'ready', data: [] } };
  const fit = projectTimeline('fit', '2025-11-01', [november], '2026-10-16', { includeToday: false });
  assert.deepEqual([fit.start, fit.finish], ['2025-11-01', '2025-11-30']);
  assert.equal(fit.bands.length, 1);
  assert.equal(fit.interval('2025-11-05', '2025-11-05').width, 100 / 30);
});

test('定位历史项目只适应已有计划，不被今天拉长，缺日期仍有明确观察窗口', () => {
  const historical = { ...project, plannedStart: '2026-04-28', plannedFinish: '2026-06-30', stages: { status: 'ready', data: [{ ...stage, plannedStart: '2026-05-06', plannedFinish: '2026-05-09' }] } };
  const fit = projectTimeline('fit', '2026-05-06', [historical], '2026-10-16', { includeToday: false });
  assert.ok(fit.finish < '2026-07-03'); assert.equal(fit.point('2026-10-16'), null);
  assert.ok(fit.point('2026-05-06') !== null);
  const unknown = projectTimeline('fit', '2026-10-16', [{ ...project, plannedStart: null, plannedFinish: null, stages: { status: 'unavailable' } }], '2026-10-16', { includeToday: false });
  assert.ok(unknown.point('2026-10-16') !== null);
});
