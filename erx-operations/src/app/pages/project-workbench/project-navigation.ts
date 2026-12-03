import type { ProjectGroup, ProjectSort, ProjectView } from './project-display.js';
import type { TimelineScale } from './timeline.js';
import { validTimelineDate } from './timeline-window.js';

export type DirectoryView = { view: ProjectView; sort: ProjectSort; group: ProjectGroup };
/** 仅保存查看位置，不包含 ERP 事实、用户身份或权限。 */
export type TimelineView = { scope: 'all' | 'project' | 'calendar'; scale: TimelineScale; focus: string; projectId: string; expanded: boolean; phasePage: number; /** 用户选择的日期视窗，助手调宽不重新适应。 */ windowStart?: string; windowFinish?: string; custom?: boolean; /** 首日内偏移比例，保留连续滚动位置。 */ windowOffset?: number; /** 目录纵向像素位置。 */ scrollTop?: number };
export function readDirectoryView(raw?: string): DirectoryView {
  let values: unknown = null;
  try { values = raw && raw.length <= 100 ? JSON.parse(raw) : null; } catch { /* 不可信地址使用默认视图。 */ }
  const [view, sort, group] = Array.isArray(values) ? values : [];
  return { view: view === 'list' ? 'list' : 'timeline', sort: sort === 'late' || sort === 'name' ? sort : 'finish', group: group === 'owner' || group === 'customer' ? group : 'none' };
}
export function readTimelineView(raw?: string): TimelineView {
  let values: unknown = null;
  try { values = raw && raw.length <= 512 ? JSON.parse(raw) : null; } catch { /* 不恢复非法定位。 */ }
  const [scope, scale, focus, projectId, expanded, phasePage, windowStart, windowFinish, custom, windowOffset, scrollTop] = Array.isArray(values) ? values : [];
  const id = typeof projectId === 'string' && projectId.length <= 160 ? projectId : '';
  const date = validTimelineDate(focus) ? focus : '';
  const window = validTimelineDate(windowStart) && validTimelineDate(windowFinish) && windowStart <= windowFinish ? { windowStart, windowFinish, custom: custom === true } : {};
  return { scope: scope === 'all' ? 'all' : scope === 'project' && id ? 'project' : 'calendar', scale: ['week', 'quarter', 'year'].includes(scale) ? scale : 'month', focus: date, projectId: id, expanded: Boolean(id) && expanded === true, phasePage: Number.isInteger(phasePage) && phasePage >= 0 && phasePage <= 100 ? phasePage : 0, ...window, windowOffset: typeof windowOffset === 'number' && Number.isFinite(windowOffset) && windowOffset >= 0 && windowOffset < 1 ? windowOffset : 0, scrollTop: typeof scrollTop === 'number' && Number.isFinite(scrollTop) && scrollTop >= 0 && scrollTop <= 1000000 ? scrollTop : 0 };
}
export function directoryViewParam(value: DirectoryView) { return JSON.stringify([value.view, value.sort, value.group]); }
export function timelineViewParam(value: TimelineView) { return JSON.stringify([value.scope, value.scale, value.focus, value.projectId, value.expanded, value.phasePage, value.windowStart, value.windowFinish, value.custom, value.windowOffset, value.scrollTop]); }
