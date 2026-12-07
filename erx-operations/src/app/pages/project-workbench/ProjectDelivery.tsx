import React, { useCallback, useState, type ReactNode } from 'react';
import { Button, Icon } from '../../native-ui.js';
import { executionLabel, type Project, type ProjectStage } from '../../../shared/project-workbench.js';
import { ProjectRows } from './ProjectRows.js';
import { stageTiming } from './delivery.js';
import { orderedProjectStages } from './project-display.js';

export function StageReadings({ project, stage, asOfDate, id, className = '' }: { project: string; stage: ProjectStage; asOfDate: string; id: string; className?: string }) {
  const timing = stageTiming(stage, asOfDate);
  const rows = [
    ['执行状态', executionLabel(stage.done, stage.status)],
    ['原计划开始', stage.plannedStart ?? '未提供'], ['原计划结束', stage.plannedFinish ?? '未提供'],
    ['实际完成', stage.actualFinish ? `${stage.actualFinish}${stage.actualFinish > asOfDate ? '（日期待核对）' : ''}` : '未提供'],
    ...(timing.delayEnd ? [[timing.kind === 'late_complete' ? '阶段晚完成' : '阶段逾期', `${timing.days} 个自然日`]] : []),
    ['成果要求', stage.requiresDeliverable === true ? '要求提交' : stage.requiresDeliverable === false ? '未强制要求' : '未提供'],
    ['已提交数量', stage.submittedCount === null ? '未提供' : `${stage.submittedCount} 份`],
  ];
  return <div id={id} role="tooltip" className={`pw-chart-tooltip ${timing.kind} ${className}`}><header><strong>{project}</strong><span>{stage.name}</span></header><dl>{rows.map(([label, value]) => <div key={label}><dt><i aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl><small>截至 {asOfDate} · 提交不等于验收</small></div>;
}
/** 悬停由 CSS 即时呈现；聚焦/点按通过受控状态固定读数，不依赖 Worker 的 DOM 引用。 */
export function ChartStage({ id, project, stage, asOfDate, children, select, inlineReadings = true }: { id: string; project: string; stage: ProjectStage; asOfDate: string; children: ReactNode; select?: () => void; inlineReadings?: boolean }) {
  const [focused, setFocused] = useState(false), [pinned, setPinned] = useState(false), [dismissed, setDismissed] = useState(false);
  const open = (focused || pinned) && !dismissed, tipId = `pw-tooltip-${id}`;
  // focus 先于 click 到达 Worker，保持回调身份，避免聚焦更新撤销在途点击。
  const focus = useCallback(() => { setFocused(true); setDismissed(false); }, []);
  const blur = useCallback(() => { setFocused(false); setPinned(false); setDismissed(false); }, []);
  const click = useCallback(() => { setPinned(!pinned); setDismissed(pinned); select?.(); }, [pinned, select]);
  const keyDown = useCallback((event: { key: string }) => { if (event.key === 'Escape') { setPinned(false); setDismissed(true); } }, []);
  return <div className={`pw-chart-hit${open ? ' is-open' : ''}${dismissed ? ' is-dismissed' : ''}`}>
    <button type="button" className="pw-chart-trigger" aria-label={`${project} · ${stage.name}阶段详情`} aria-describedby={tipId} aria-expanded={open}
      onFocus={focus} onBlur={blur} onClick={click} onKeyDown={keyDown}>{children}</button>
    {inlineReadings && <StageReadings project={project} stage={stage} asOfDate={asOfDate} id={tipId} />}
  </div>;
}
export function DeliveryStageMap({ project, asOfDate, open, selectedId, select }: { project: Project; asOfDate: string; open: (id: string) => void; selectedId: string | null; select: (id: string) => void }) {
  const stages = orderedProjectStages(project);
  const selectedStage = stages.find(s => s.id === selectedId);
  if (!stages.length) return null;
  return <section className="pw-stage-map-section" aria-label="项目阶段交付地图"><div className="pw-section-heading"><h2>项目阶段交付地图</h2><small>原计划顺序 · 阶段可并行</small></div><div className="pw-stage-map"><ProjectRows items={stages} size={8} label="阶段" render={stage => {
    const timing = stageTiming(stage, asOfDate), current = stage.id === project.currentStageId;
    return <article key={stage.id} className={`pw-map-card ${timing.kind}${current ? ' current' : ''}${stage.id === selectedStage?.id ? ' selected' : ''}`}><ChartStage id={`map-${project.id}-${stage.id}`} project={project.name} stage={stage} asOfDate={asOfDate} select={() => select(stage.id)}>
      <span className="pw-map-node"><Icon name={stage.done === true ? 'check' : timing.kind === 'overdue' ? 'clock-alert' : current ? 'flag' : 'circle'} /></span><strong>{stage.name}</strong><span className="pw-map-dates">{stage.plannedStart ?? '未提供'}—{stage.plannedFinish ?? '未提供'}</span><span className={`pw-timing ${timing.kind}`}>{current ? '当前 · ' : ''}{timing.label}</span><span className="pw-map-results">{stage.submittedCount === null ? '提交数量未提供' : `已提交 ${stage.submittedCount} 份`}</span>
    </ChartStage></article>;
  }} /></div>{selectedStage && <div className="pw-map-inspect"><span>{selectedStage.name} · {selectedStage.requiresDeliverable === true ? '要求提交成果' : selectedStage.requiresDeliverable === false ? '未强制要求提交成果' : '成果要求待核对'}</span><Button variant="link" onClick={() => open(`stage:${selectedStage.id}`)}>查看阶段记录<Icon name="arrow-up-right" /></Button></div>}</section>;
}
