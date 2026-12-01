import { projectTimeline, type TimelineScale } from './timeline.js';
import { timelineDate, timelineDays, timelineDayOffset, type TimelineWindow } from './timeline-window.js';

/** 日期密度由所选跨度和真实可见宽度决定；固定列不计入日期画布。 */
export function timelineViewport(window: TimelineWindow, bounds: TimelineWindow, clientWidth: number) {
  const width = clientWidth > 0 ? clientWidth : 1000;
  const fixedWidth = Math.min(width < 760 ? 160 : width < 1100 ? 460 : 520, Math.max(96, width - 80));
  const plotWidth = Math.max(40, width - fixedWidth), days = timelineDays(window), worldDays = timelineDays(bounds);
  const pixelsPerDay = plotWidth / days;
  return { bounds, days, worldDays, fixedWidth, plotWidth, pixelsPerDay, width: fixedWidth + worldDays * pixelsPerDay };
}
export type TimelineViewport = ReturnType<typeof timelineViewport>;
export function viewportOffset(view: TimelineViewport, window: TimelineWindow, fraction = 0) {
  return Math.max(0, Math.min((view.worldDays - view.days) * view.pixelsPerDay, (timelineDayOffset(view.bounds.start, window.start) + fraction) * view.pixelsPerDay));
}
export function viewportWindow(view: TimelineViewport, left: number) {
  const raw = Math.max(0, Math.min(view.worldDays - view.days, left / view.pixelsPerDay));
  // 浏览器按设备像素取整 scrollLeft；半像素内的整日边界仍视为同一天。
  const nearest = Math.round(raw), position = Math.abs(raw - nearest) * view.pixelsPerDay <= .5 ? nearest : raw;
  const whole = Math.floor(position + 1e-7), offset = Math.max(0, position - whole), start = timelineDate(view.bounds.start, whole);
  return { window: { start, finish: timelineDate(start, view.days - 1) }, offset };
}

/** 世界坐标保持不动，只生成视窗附近的刻度；多年计划不会耗尽Guest节点预算。 */
export function viewportDomain(view: TimelineViewport, window: TimelineWindow, offset: number, scale: TimelineScale, asOfDate: string) {
  const base = projectTimeline(scale, window.start, [], asOfDate, { window: view.bounds });
  const near = { start: [view.bounds.start, timelineDate(window.start, -view.days * 2)].sort().at(-1)!, finish: [view.bounds.finish, timelineDate(window.finish, view.days * 2 + 1)].sort()[0]! };
  const axis = projectTimeline(scale, window.start, [], asOfDate, { window: near, visibleDays: view.days, pixelWidth: timelineDays(near) * view.pixelsPerDay });
  const origin = timelineDayOffset(view.bounds.start, near.start), ratio = timelineDays(near) / view.worldDays;
  const visible = { left: (timelineDayOffset(view.bounds.start, window.start) + offset) / view.worldDays * 100, right: (timelineDayOffset(view.bounds.start, window.start) + offset + view.days) / view.worldDays * 100 };
  const low = timelineDayOffset(view.bounds.start, window.start) + offset, high = low + view.days;
  return { ...base, visible, minBarPercent: 3 / (view.worldDays * view.pixelsPerDay) * 100,
    ticks: axis.ticks.map(t => ({ ...t, position: origin / view.worldDays * 100 + t.position * ratio })),
    bands: axis.bands.map(b => ({ ...b, left: origin / view.worldDays * 100 + b.left * ratio, width: b.width * ratio })),
    weekends: axis.weekends.map(w => ({ left: origin / view.worldDays * 100 + w.left * ratio, width: w.width * ratio })),
    interval(start: string | null, finish: string | null) {
      const span = base.interval(start, finish);
      if (!span || !start || !finish) return span;
      const a = timelineDayOffset(view.bounds.start, start), b = timelineDayOffset(view.bounds.start, finish) + 1;
      return { ...span, clippedStart: a < low && b > low, clippedFinish: a < high && b > high };
    },
  };
}

/** 缩放以当前视窗中心为锚点，奇偶天数变化所产生的半日偏移也保留。 */
export function resizeViewportWindow(window: TimelineWindow, days: number, offset = 0) {
  const shift = (timelineDays(window) - days) / 2 + offset, whole = Math.floor(shift), start = timelineDate(window.start, whole);
  return { window: { start, finish: timelineDate(start, days - 1) }, offset: shift - whole };
}
