import { useEffect, useRef, useState } from 'react';
import type { ScrollViewportRequest, ScrollViewportSnapshot } from '@77-zhike/app-sdk/ui';
import { useProjectEvent } from './useProjectEvent.js';
import { timelineViewport, viewportOffset, viewportWindow } from './timeline-viewport.js';
import type { TimelineWindow } from './timeline-window.js';
import type { TimelineView } from './project-navigation.js';

export function useGanttViewport({ window, bounds, state, revision, update, active = true }: { window: TimelineWindow; bounds: TimelineWindow; state: TimelineView; revision: number; update(patch: Partial<TimelineView>): void; active?: boolean }) {
  const [width, setWidth] = useState(0), [request, setRequest] = useState<ScrollViewportRequest>();
  const [ready, setReady] = useState(false);
  const geometry = timelineViewport(window, bounds, width);
  const latest = useRef({ window, state, geometry, width, update, active }); latest.current = { window, state, geometry, width, update, active };
  const issued = useRef<{ request: ScrollViewportRequest; sequence: number } | undefined>(undefined), sequence = useRef(0), commandId = useRef(0);
  useEffect(() => {
    if (!width || !active) return;
    const value = latest.current;
    const next = { id: ++commandId.current, left: viewportOffset(value.geometry, value.window, value.state.windowOffset ?? 0), top: value.state.scrollTop ?? 0 };
    issued.current = { request: next, sequence: sequence.current };
    setRequest(next);
    // 原生滚动只更新位置；显式导航、尺寸变化和详情出栈才重新定位。
  }, [width, geometry.fixedWidth, geometry.days, bounds.start, bounds.finish, revision, active]);
  const observe = useProjectEvent((snapshot: ScrollViewportSnapshot) => {
    if (snapshot.sequence <= sequence.current) return;
    sequence.current = snapshot.sequence;
    const value = latest.current;
    if (!value.active) return;
    if (snapshot.clientWidth <= 0) return;
    if (Math.abs(snapshot.clientWidth - value.width) > .5) { setWidth(snapshot.clientWidth); return; }
    const pending = issued.current;
    if (!pending || snapshot.appliedRequestId !== pending.request.id || snapshot.sequence <= pending.sequence) return;
    setReady(true);
    const next = viewportWindow(value.geometry, snapshot.scrollLeft);
    const changed = next.window.start !== value.window.start || next.window.finish !== value.window.finish || Math.abs(next.offset - (value.state.windowOffset ?? 0)) > .0001;
    const vertical = Math.abs(snapshot.scrollTop - (value.state.scrollTop ?? 0)) > .5;
    if (changed || vertical) value.update({ ...(changed ? { windowStart: next.window.start, windowFinish: next.window.finish, focus: next.window.start, windowOffset: next.offset } : {}), scrollTop: snapshot.scrollTop });
  });
  return { geometry, request, ready, observe };
}
