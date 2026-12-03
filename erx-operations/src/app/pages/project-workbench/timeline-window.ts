import type { Project } from '../../../shared/project-workbench.js';
import { projectTimeline } from './timeline.js';

const day = 86400000;
const stamp = (date: string) => Date.parse(`${date}T00:00:00Z`);
const plain = (time: number) => new Date(time).toISOString().slice(0, 10);
export type TimelineWindow = { start: string; finish: string };
export const timelineDays = (range: TimelineWindow) => Math.round((stamp(range.finish) - stamp(range.start)) / day) + 1;
export const timelineDayOffset = (from: string, to: string) => Math.round((stamp(to) - stamp(from)) / day);
export const timelineDate = (from: string, offset: number) => plain(stamp(from) + Math.round(offset) * day);

export function validTimelineDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(stamp(value)) && plain(stamp(value)) === value;
}

/** 总览覆盖已读原计划、今天及所选窗口；它不因用户拖动选区而重新适应。 */
export function timelineOverview(projects: Project[], focus: string, asOfDate: string, window: TimelineWindow): TimelineWindow {
  const plan = projectTimeline('fit', focus, projects, asOfDate);
  const start = [plan.start, window.start].sort()[0]!, finish = [plan.finish, window.finish].sort().at(-1)!;
  return { start: timelineDate(start, -30), finish: timelineDate(finish, 30) };
}

/** 平移保持天数，触及总览边界时整体收束，不缩短选区。 */
export function moveTimelineWindow(window: TimelineWindow, delta: number, bounds: TimelineWindow): TimelineWindow {
  const offset = Math.max(0, Math.min(timelineDays(bounds) - timelineDays(window), timelineDayOffset(bounds.start, window.start) + Math.round(delta)));
  const start = timelineDate(bounds.start, offset);
  return { start, finish: timelineDate(start, timelineDays(window) - 1) };
}

export function resizeTimelineWindow(window: TimelineWindow, edge: 'start' | 'finish', value: string, bounds: TimelineWindow): TimelineWindow {
  const clamp = (date: string, low: string, high: string) => date < low ? low : date > high ? high : date;
  return edge === 'start' ? { start: clamp(value, bounds.start, window.finish), finish: window.finish }
    : { start: window.start, finish: clamp(value, window.start, bounds.finish) };
}
