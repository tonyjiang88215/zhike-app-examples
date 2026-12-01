import React from 'react';
import {EntityPreview} from '../../workbench-ui.js';
import { useProjectEvent } from './useProjectEvent.js';
import { Button, Icon } from '../../native-ui.js';
import { currentStage, executionLabel, type Project, type ProjectStage } from '../../../shared/project-workbench.js';
import { ChartStage } from './ProjectDelivery.js';
import { stageTiming } from './delivery.js';
import type { projectTimeline } from './timeline.js';
import type { viewportDomain } from './timeline-viewport.js';

export type GanttDomain = ReturnType<typeof projectTimeline> & Partial<Pick<ReturnType<typeof viewportDomain>, 'visible' | 'minBarPercent'>>;
export function PlanDates({ start, finish, contextYear }: { start: string | null; finish: string | null; contextYear?: string }) {
  const startYear = start?.slice(0, 4), finishYear = finish?.slice(0, 4), year = startYear ?? finishYear;
  const crossYear = startYear && finishYear && startYear !== finishYear;
  const label = `原计划开始 ${start ?? '未提供'}，结束 ${finish ?? '未提供'}`;
  if (!start && !finish) return <span className="pg-dates" title={label}>未提供</span>;
  return <span className="pg-dates" title={label} aria-label={label}><span className="pg-date-range"><span>{crossYear && <small>{startYear}</small>}<time dateTime={start ?? undefined}>{start?.slice(5).replace('-', '/') ?? '未提供'}</time></span><Icon name="arrow-right" /><span>{crossYear && <small>{finishYear}</small>}<time dateTime={finish ?? undefined}>{finish?.slice(5).replace('-', '/') ?? '未提供'}</time></span></span>{!crossYear && year !== contextYear && <small>{year} 年</small>}</span>;
}
function WindowNotice({ start, finish, domain, locate, label }: { start: string | null; finish: string | null; domain: GanttDomain; locate: () => void; label: string }) {
  const date = finish ?? start;
  if (!date) return <span className="pg-undated">计划日期未提供</span>;
  if (start && finish && start > finish) return <span className="pg-undated">计划起止待核对</span>;
  if (date >= domain.start && date <= domain.finish) return <span className="pg-undated">计划日期不完整</span>;
  const before = date < domain.start;
  return <Button variant="link" label={label} onClick={locate}><Icon name={before ? 'arrow-left' : 'arrow-right'} />{before ? '计划在此范围之前' : '计划在此范围之后'}</Button>;
}
export function GanttProjectRow({ project: p, domain, asOfDate, expanded, toggle, enter, locate }: { project: Project; domain: GanttDomain; asOfDate: string; expanded: boolean; toggle: () => void; enter: () => void; locate: () => void }) {
  const activate = useProjectEvent(toggle);
  const stages = p.stages.status === 'ready' ? p.stages.data : null, plan = domain.interval(p.plannedStart, p.plannedFinish);
  const current = currentStage(p), timing = current && stageTiming(current, asOfDate);
  return <article className={`pg-row pg-project${expanded ? ' pg-selected' : ''}`} aria-label={`${p.name}项目计划`}>
    <div className="pg-fixed"><div className="pg-name"><button className="pg-expand" type="button" aria-label={`${expanded ? '收起' : '展开'}${p.name}阶段`} aria-expanded={expanded} onClick={activate}><Icon name={expanded ? 'chevron-down' : 'chevron-right'} /></button><div><EntityPreview title={p.name} rows={[['客户',p.customer||'—'],['负责人',p.owner||'—'],['原计划开始',p.plannedStart??'—'],['原计划结束',p.plannedFinish??'—']]} action={enter} actionLabel="打开项目"><Button variant="link" onClick={enter}><span>{p.name}</span></Button></EntityPreview><small title={`${p.customer} · ${p.owner}`}>{p.customer || '客户未提供'} · {p.owner || '负责人未提供'}</small></div></div><PlanDates start={p.plannedStart} finish={p.plannedFinish} /><span className="pg-project-status">{stages ? `${stages.filter(s => s.done === true).length}/${stages.length} 阶段完成` : '阶段资料不可读'}{timing?.kind === 'overdue' && <small className="pw-timing overdue" title={`当前阶段：${current!.name}`}>逾期 {timing.days} 天</small>}</span></div>
    <div className="pg-plot"><Button variant="ghost" className="pg-locate" label={`定位${p.name}计划`} onClick={locate}><Icon name="crosshair" /></Button>{plan ? <button type="button" className={`pg-summary-bar${plan.clippedStart ? ' pg-clipped-start' : ''}${plan.clippedFinish ? ' pg-clipped-finish' : ''}`} style={{ left: `${plan.left}%`, width: `${Math.max(domain.minBarPercent ?? .25, plan.width)}%` }} title={`${p.plannedStart} 至 ${p.plannedFinish}${plan.clippedStart || plan.clippedFinish ? ' · 计划延续到当前窗口之外' : ''}`} aria-label={`展开${p.name}原计划内的阶段`} onClick={activate}><span className="pg-summary-label" style={planLabelStyle(plan, domain)}>项目原计划</span>{!domain.visible && plan.clippedStart && <i className="pg-continuation before" aria-hidden="true"><Icon name="chevrons-left" /></i>}{!domain.visible && plan.clippedFinish && <i className="pg-continuation after" aria-hidden="true"><Icon name="chevrons-right" /></i>}</button> : <WindowNotice start={p.plannedStart} finish={p.plannedFinish} domain={domain} locate={locate} label={`查看${p.name}计划日期`} />}<Continuation domain={domain} span={plan} /></div>
  </article>;
}
export function GanttStageRow({ project: p, stage: s, slot, domain, asOfDate, locate }: { project: Project; stage: ProjectStage; slot: number; domain: GanttDomain; asOfDate: string; locate: () => void }) {
  const timing = stageTiming(s, asOfDate), span = domain.interval(s.plannedStart, s.plannedFinish), end = domain.point(s.plannedFinish), current = s.id === p.currentStageId;
  const position = span ? { left: `${span.left}%`, width: `${Math.max(domain.minBarPercent ?? .25, span.width)}%` } : end !== null && !(s.plannedStart && s.plannedFinish && s.plannedStart > s.plannedFinish) ? { left: `${end}%`, width: '24px', transform: 'translateX(-50%)' } : null;
  return <article className={`pg-row pg-stage pg-s-${slot}${current ? ' pg-current' : ''}`} aria-label={`${p.name} · ${s.name}阶段计划`}>
    <div className="pg-fixed"><div className="pg-name"><span className="pg-stage-indent" /><span title={s.name}>{s.name}</span>{current && <span className="pg-current-label">当前</span>}</div><PlanDates start={s.plannedStart} finish={s.plannedFinish} contextYear={p.plannedStart?.slice(0, 4) === p.plannedFinish?.slice(0, 4) ? p.plannedStart?.slice(0, 4) : undefined} /><span className={`pg-status pw-timing ${timing.kind}`}>{timing.kind === 'overdue' || timing.kind === 'late_complete' ? timing.label : executionLabel(s.done, s.status)}</span></div>
    <div className="pg-plot">{position ? <div className={`pg-stage-hit ${timing.kind}${span ? '' : ' pg-end-only'}${span?.clippedStart ? ' pg-clipped-start' : ''}${span?.clippedFinish ? ' pg-clipped-finish' : ''}`} style={position}><ChartStage id={`gantt-${p.id}-${s.id}`} project={p.name} stage={s} asOfDate={asOfDate} inlineReadings={false}><span className="pg-stage-plan"><span className="pg-stage-label" style={span ? planLabelStyle(span, domain) : undefined}>{s.name}</span>{!domain.visible && span?.clippedStart && <i className="pg-continuation before" aria-hidden="true"><Icon name="chevrons-left" /></i>}{!domain.visible && span?.clippedFinish && <i className="pg-continuation after" aria-hidden="true"><Icon name="chevrons-right" /></i>}</span></ChartStage></div> : <WindowNotice start={s.plannedStart} finish={s.plannedFinish} domain={domain} locate={locate} label={`定位${s.name}阶段计划`} />}<Continuation domain={domain} span={span} /></div>
  </article>;
}

function Continuation({ domain, span }: { domain: GanttDomain; span: ReturnType<GanttDomain['interval']> }) {
  if (!domain.visible || !span) return null;
  return <>{span.clippedStart && <i className="pg-view-continuation before" style={{ left: `${domain.visible.left}%` }} aria-hidden="true"><Icon name="chevrons-left" /></i>}{span.clippedFinish && <i className="pg-view-continuation after" style={{ left: `${domain.visible.right}%` }} aria-hidden="true"><Icon name="chevrons-right" /></i>}</>;
}

/** 文字锚定可见计划段，原区间与延续箭头仍使用完整日期位置。 */
function planLabelStyle(plan: NonNullable<ReturnType<GanttDomain['interval']>>, domain: GanttDomain): React.CSSProperties {
  const width = Math.max(domain.minBarPercent ?? .25, plan.width);
  const start = Math.max(plan.left, domain.visible?.left ?? 0);
  const finish = Math.min(plan.left + width, domain.visible?.right ?? 100);
  return { left: `${(start - plan.left) / width * 100}%`, width: `${Math.max(0, finish - start) / width * 100}%`, paddingLeft: plan.clippedStart ? 18 : 7, paddingRight: plan.clippedFinish ? 18 : 7 };
}
