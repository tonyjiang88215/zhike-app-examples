import React, { useEffect, useState } from 'react';
import { ScrollViewport, FilterSelect } from '@77-zhike/app-sdk/ui';
import { useProjectEvent } from './useProjectEvent.js';
import { Button, Icon } from '../../native-ui.js';
import { currentStage, type Project } from '../../../shared/project-workbench.js';
import { StageReadings } from './ProjectDelivery.js';
import { GanttProjectRow, GanttStageRow } from './GanttRows.js';
import { GanttAxis } from './GanttAxis.js';
import { resizeViewportWindow, viewportDomain } from './timeline-viewport.js';
import { useGanttViewport } from './useGanttViewport.js';
import { GanttDateJump } from './GanttDateJump.js';
import { GanttNavigator } from './GanttNavigator.js';
import { timelineDate, timelineDays, timelineOverview, type TimelineWindow } from './timeline-window.js';
import { orderedProjectStages, projectGroupLabel, type ProjectGroup } from './project-display.js';
import { moveTimelineFocus, projectTimeline, timelineScales, type TimelineScale } from './timeline.js';
import type { TimelineView } from './project-navigation.js';

const phaseBatch = 24;
// 浮层放在滚动区外；槽只对应当前展开阶段的一批，不随企业项目数增长。
export const ganttTooltipStyles = Array.from({ length: phaseBatch }, (_, i) => `.pg:has(.pg-s-${i} .is-open) .pg-tip-${i}`).join(',') + '{visibility:visible;opacity:1}' + '@media(hover:hover){.pg:not(:has(.is-open)){' + Array.from({ length: phaseBatch }, (_, i) => `&:has(.pg-s-${i} .pw-chart-hit:hover:not(:focus-within):not(.is-dismissed)) .pg-tip-${i}`).join(',') + '{visibility:visible;opacity:1}}}';

function planFocus(p: Project, fallback: string) { const s = currentStage(p); return s?.plannedStart ?? s?.plannedFinish ?? p.plannedStart ?? p.plannedFinish ?? fallback; }

export function ProjectGantt({ projects, asOfDate, enter, group = 'none', state, change, active = true }: { projects: Project[]; asOfDate: string; enter: (id: string) => void; group?: ProjectGroup; state: TimelineView; change: (value: TimelineView) => void; active?: boolean }) {
  const { scope, scale, phasePage } = state, focus = state.focus || asOfDate, selectedId = state.projectId, expandedId = state.expanded ? selectedId : '';
  const update = (patch: Partial<TimelineView>) => change({ ...state, ...patch });
  const identity = projects.map(p => p.id).join(':'), selected = projects.find(p => p.id === selectedId), expanded = projects.find(p => p.id === expandedId);
  const fitted = scope === 'project' && selected ? [selected] : projects;
  const initial = projectTimeline(scope === 'calendar' || scope === 'project' && !selected ? scale : 'fit', focus, fitted, asOfDate, { includeToday: false });
  const window = state.windowStart && state.windowFinish ? { start: state.windowStart, finish: state.windowFinish } : { start: initial.start, finish: initial.finish };
  const [overview, setOverview] = useState(() => timelineOverview(projects, focus, asOfDate, window));
  const [navigationRevision, setNavigationRevision] = useState(0);
  const viewport = useGanttViewport({ window, bounds: overview, state, revision: navigationRevision, update, active });
  useEffect(() => {
    const patch: Partial<TimelineView> = {};
    if (selectedId && !selected) Object.assign(patch, { projectId: '', expanded: false, phasePage: 0, scope: 'calendar' });
    if (!state.windowStart) Object.assign(patch, { windowStart: window.start, windowFinish: window.finish });
    if (Object.keys(patch).length) update(patch);
  }, [identity]);
  const overviewStart = timelineOverview(projects, focus, asOfDate, window);
  const sourceRange = projectTimeline('fit', asOfDate, projects, asOfDate);
  // 筛选或计划变化时重算总览；拖动本身不重算比例，主图窗口保持。
  useEffect(() => { setOverview(overviewStart); }, [identity, asOfDate, sourceRange.start, sourceRange.finish]);
  const domain = viewportDomain(viewport.geometry, window, state.windowOffset ?? 0, scale, asOfDate), today = domain.point(asOfDate);
  const stages = expanded ? orderedProjectStages(expanded) : [];
  const last = Math.max(0, Math.ceil(stages.length / phaseBatch) - 1), page = Math.min(phasePage, last), visibleStages = stages.slice(page * phaseBatch, (page + 1) * phaseBatch);
  const setWindow = (next: TimelineWindow, patch: Partial<TimelineView> = {}, fromNavigator = false) => {
    setOverview(previous => ({ start: [previous.start, next.start].sort()[0]!, finish: [previous.finish, next.finish].sort().at(-1)! }));
    if (!fromNavigator) { setNavigationRevision(value => value + 1); }
    update({ windowStart: next.start, windowFinish: next.finish, windowOffset: 0, focus: next.start, ...patch });
    if (fromNavigator) setNavigationRevision(value => value + 1);
  };
  const locate = (p: Project) => {
    const range = projectTimeline('fit', planFocus(p, asOfDate), [p], asOfDate, { includeToday: false });
    setWindow(range, { projectId: p.id, expanded: true, phasePage: 0, scope: 'project', custom: false });
  };
  const toggle = (p: Project) => update( { projectId: p.id, expanded: expandedId !== p.id, phasePage: 0, ...(scope === 'project' && p.id !== selectedId ? { scope: 'calendar', custom: true } : {}) });
  const period = (direction: -1 | 1) => {
    const start = state.custom || scale === 'week' || scale === 'month' ? timelineDate(window.start, direction * 7) : moveTimelineFocus(window.start, scale, direction);
    setWindow({ start, finish: timelineDate(start, timelineDays(window) - 1) }, { scope: 'calendar', custom: state.custom || scope !== 'calendar', windowOffset: state.windowOffset ?? 0 });
  };
  const jump = (date: string) => {
    const start = timelineDate(date, -Math.floor(timelineDays(window) / 2));
    setWindow({ start, finish: timelineDate(start, timelineDays(window) - 1) }, { scope: 'calendar', custom: state.custom || scope !== 'calendar' });
  };
  const all = () => setWindow(projectTimeline('fit', focus, projects, asOfDate, { includeToday: false }), { scope: 'all', projectId: '', expanded: false, phasePage: 0, custom: false });
  const scaleChange = useProjectEvent((value: string) => {
    const next = value as TimelineScale;
    if (next === 'fit') { if (selected) locate(selected); else all(); }
    else if (next in timelineScales) {
      const center = timelineDate(window.start, Math.floor(timelineDays(window) / 2));
      const target = projectTimeline(next, center, projects, asOfDate);
      const resized = resizeViewportWindow(window, timelineDays(target), state.windowOffset ?? 0);
      setWindow(resized.window, { scale: next, scope: 'calendar', custom: false, windowOffset: resized.offset });
    }
  });
  const center = timelineDate(window.start, Math.floor(timelineDays(window) / 2));
  const locateChange = useProjectEvent((value: string) => { const p = projects.find(p => p.id === value); if (p) locate(p); });
  return <section className="pg-gantt" aria-label="项目与阶段甘特图"><p className="pw-timeline-scope">当前时间窗 {window.start}—{timelineDate(window.finish,(state.windowOffset??0)>.0001?1:0)} · 窗外计划不会显示在此处，可用行内定位或下方计划总览查看</p>
    <div className={`pg-frame pg${viewport.geometry.fixedWidth <= 160 ? ' pg-compact' : ''}`} style={{ '--pg-fixed-width': `${viewport.geometry.fixedWidth}px`, '--pg-visible-start': `${domain.visible.left}%`, '--pg-visible-end': `${domain.visible.right}%` } as React.CSSProperties}><div className="pg-axis-tools"><Button variant="ghost" onClick={() => jump(asOfDate)}>今天</Button><details className="pg-navigation"><summary aria-label="时间导航"><span>{state.custom ? '自定义' : scope === 'calendar' ? timelineScales[scale] : '全貌'}</span><Icon name="chevron-down" /></summary><div className="pg-navigation-options"><span className="pg-visible-range" role="status" aria-label="显示时间范围">{window.start} — {timelineDate(window.finish, (state.windowOffset ?? 0) > .0001 ? 1 : 0)}</span><div className="pg-zoom"><div className="pg-scale"><FilterSelect label="时间尺度" value={state.custom ? 'custom' : scope === 'calendar' ? scale : 'fit'} onValueChange={scaleChange} options={[...(state.custom ? [{ value: 'custom', label: '自定义范围' }] : []), ...Object.entries(timelineScales).map(([value, label]) => ({ value, label: value === 'fit' ? '计划全貌' : label }))]} /></div><div className="pw-period-controls"><Button variant="outline" label={state.custom || scale === 'week' || scale === 'month' ? '前移一周' : scale === 'quarter' ? '前移一季度' : '前移一年'} onClick={() => period(-1)}><Icon name="chevron-left" /></Button><Button variant="outline" onClick={() => jump(asOfDate)}>今天</Button><Button variant="outline" label={state.custom || scale === 'week' || scale === 'month' ? '后移一周' : scale === 'quarter' ? '后移一季度' : '后移一年'} onClick={() => period(1)}><Icon name="chevron-right" /></Button></div></div><GanttDateJump key={center} date={center} jump={jump} /><div className="pg-location"><span>定位项目</span><FilterSelect label="定位项目" placeholder="定位项目…" value={selected?.id ?? '__locate__'} onValueChange={locateChange} options={[{ value: '__locate__', label: '定位项目…' }, ...projects.map(p => ({ value: p.id, label: p.name }))]} /></div><Button variant="outline" label="查看全部项目计划" onClick={all}>查看全部项目计划</Button><small>{scope === 'project' && selected ? `${selected.name} · 项目计划` : scope === 'all' ? `本页 ${projects.length} 个项目 · 计划总览` : '日历视窗'}{expanded ? ` · 已展开 ${stages.length} 个阶段` : ' · 展开项目查看阶段'}</small></div></details></div><div className="pg-viewport"><ScrollViewport label="可双向滚动的项目时间线" request={viewport.request} onViewportChange={viewport.observe} contentStyle={{ width: viewport.geometry.width }}><div className="pg-calendar" style={{ visibility: viewport.ready ? 'visible' : 'hidden' }}>
      <div className="pg-grid" aria-hidden="true">{domain.weekends.map(weekend => <span key={weekend.left} className="pg-weekend" style={{ left: `${weekend.left}%`, width: `${weekend.width}%` }} />)}{domain.ticks.map(tick => <span key={tick.date} className="pg-guide" style={{ left: `${tick.position}%` }} />)}{domain.bands.map(band => <span key={band.label} className="pg-guide pg-month-guide" style={{ left: `${band.left}%` }} />)}{today !== null && <span className="pg-today-line" style={{ left: `${today}%` }} />}</div>
      <GanttAxis domain={domain} today={today} />
      {projects.map((p, index) => <React.Fragment key={p.id}>
        {group !== 'none' && (!index || projectGroupLabel(p, group) !== projectGroupLabel(projects[index - 1]!, group)) && <div className="pg-group"><span>{projectGroupLabel(p, group)}</span></div>}
        <div className="pg-project-group"><GanttProjectRow project={p} domain={domain} asOfDate={asOfDate} expanded={expandedId === p.id} toggle={() => toggle(p)} enter={() => enter(p.id)} locate={() => locate(p)} />
        {expandedId === p.id && <>{p.stages.status === 'unavailable' ? <p className="pg-stage-note">阶段资料不可读，可进入项目刷新核对。</p> : !stages.length ? <p className="pg-stage-note">完整来源中暂无阶段记录。</p> : visibleStages.map((stage, slot) => <GanttStageRow key={stage.id} project={p} stage={stage} slot={slot} domain={domain} asOfDate={asOfDate} locate={() => jump(stage.plannedStart ?? stage.plannedFinish ?? asOfDate)} />)}
          {last > 0 && <div className="pg-stage-pagination"><span>阶段 {page * phaseBatch + 1}—{Math.min((page + 1) * phaseBatch, stages.length)} / {stages.length}</span><Button variant="ghost" disabled={!page} onClick={() => update({ phasePage: page - 1 })}>上页阶段</Button><Button variant="ghost" disabled={page === last} onClick={() => update({ phasePage: page + 1 })}>下页阶段</Button></div>}
        </>}</div>
      </React.Fragment>)}
      {!projects.length && <p className="pw-empty">本页筛选范围内暂无项目。</p>}
    </div></ScrollViewport></div><div className="pw-timeline-readouts pg-readouts">{expanded && visibleStages.map((s, slot) => <StageReadings key={s.id} project={expanded.name} stage={s} asOfDate={asOfDate} id={`pw-tooltip-gantt-${expanded.id}-${s.id}`} className={`pg-tip-${slot}`} />)}</div></div>
    <GanttNavigator projects={projects} window={window} bounds={overview} offset={state.windowOffset ?? 0} change={(next, resize, offset = 0) => setWindow(next, { windowOffset: offset, scope: 'calendar', custom: resize || state.custom || scope !== 'calendar' }, true)} />
    <div className="pg-legend"><span><i className="pg-legend-project" />项目原计划</span><span><i className="pg-legend-stage" />阶段原计划</span><span><i className="pg-legend-done" />阶段已完成</span><span><i className="pg-legend-overdue" />逾期 / 晚完成</span><small>逾期不延长原计划条，提交不等于验收。</small></div>
  </section>;
}
