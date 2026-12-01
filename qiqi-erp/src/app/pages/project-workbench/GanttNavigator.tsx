import React from 'react';
import { Slider, type SliderChange } from '@77-zhike/app-sdk/ui';
import { useProjectEvent } from './useProjectEvent.js';
import type { Project } from '../../../shared/project-workbench.js';
import { resizeTimelineWindow, timelineDate, timelineDayOffset, timelineDays, type TimelineWindow } from './timeline-window.js';

export function GanttNavigator({ projects, window, bounds, offset = 0, change }: { projects: Project[]; window: TimelineWindow; bounds: TimelineWindow; offset?: number; change: (window: TimelineWindow, resize: boolean, offset?: number) => void }) {
  const days = timelineDays(bounds), count = timelineDays(window), naturalStart = timelineDayOffset(bounds.start, window.start);
  const start = Math.max(0, Math.min(days - count, naturalStart + offset));
  const visibleFinish = timelineDate(window.finish, offset > .0001 ? 1 : 0);
  const navigate = useProjectEvent((event: SliderChange) => {
    if (typeof event.value === 'number') return;
    const [from, to] = event.value;
    if (event.handle === 'range') {
      const first = Math.floor(from), fraction = from - first;
      change({ start: timelineDate(bounds.start, first), finish: timelineDate(bounds.start, first + count - 1) }, false, fraction);
    } else if (event.handle === 'start' || event.handle === 'end') {
      const edge = event.handle === 'start' ? 'start' : 'finish';
      change(resizeTimelineWindow(window, edge, timelineDate(bounds.start, Math.round(event.handle === 'start' ? from : to) - (edge === 'finish' ? 1 : 0)), bounds), true, 0);
    }
  });
  return <section className="pg-navigator" aria-label="完整计划时间导航">
    <div className="pg-navigator-heading"><strong>计划总览</strong><span>拖动选区浏览 · 拖动两端调整范围</span><span className="pg-navigator-window"><time>{window.start}</time><span>—</span><time>{visibleFinish}</time></span><span>{count} 天</span></div>
    <div className="pg-navigator-track">
      <svg className="pg-navigator-plans" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">{projects.flatMap((p, index) => p.plannedStart && p.plannedFinish && p.plannedStart <= p.plannedFinish ? [<rect key={p.id} x={timelineDayOffset(bounds.start, p.plannedStart) / days * 1000} y={4 + index / Math.max(1, projects.length) * 30} width={Math.max(1, (timelineDayOffset(p.plannedStart, p.plannedFinish) + 1) / days * 1000)} height={Math.max(1, Math.min(3, 28 / Math.max(1, projects.length)))} rx={1} />] : [])}</svg>
      <div className="pg-navigator-control"><Slider label="时间选区" min={0} max={days} step={1} minRange={1} value={[start, start + count]} handleLabels={['时间选区开始', '时间选区结束']} valueTexts={[window.start, visibleFinish]} onValueChange={navigate} /></div>
    </div>
    <div className="pg-navigator-labels"><time dateTime={bounds.start}>{bounds.start}</time><span>本页 {projects.length} 个项目原计划</span><time dateTime={bounds.finish}>{bounds.finish}</time></div>
  </section>;
}
