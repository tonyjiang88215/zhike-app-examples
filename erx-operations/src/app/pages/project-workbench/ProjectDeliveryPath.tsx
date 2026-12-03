import React, { useState } from 'react';
import { Button, Icon } from '../../native-ui.js';
import { EntityPreview, Hint } from '../../workbench-ui.js';
import { orderedProjectStages } from './project-display.js';
import { stageTiming } from './delivery.js';
import { projectNextPlan } from '../../../shared/project-review.js';
import type { ProjectTab, ProjectWorkbench } from '../../../shared/project-workbench.js';

function PhaseDates({ start, finish }: { start: string | null; finish: string | null }) {
  const sameYear = start && finish && start.slice(0, 4) === finish.slice(0, 4);
  return <time title={`${start ?? '—'} — ${finish ?? '—'}`}>{sameYear ? `${start.slice(0, 4)} · ${start.slice(5).replace('-', '/')}—${finish.slice(5).replace('-', '/')}` : <><span>{start ?? '—'}</span><span> — {finish ?? '—'}</span></>}</time>;
}
const hours = (value: number | null) => value === null ? '—' : `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 小时`;
export function ProjectDeliveryPath({ value, stage, changeStage, open, tab, title = '交付路径' }: {
  value: ProjectWorkbench; stage: string; changeStage: (id: string) => void; open?: (id: string) => void; tab?: (tab: ProjectTab, stage?: string) => void; title?: string;
}) {
  const [page, setPage] = useState(0);
  const stages = orderedProjectStages(value.project), current = stages.find(s => s.id === value.project.currentStageId);
  const selected = stage === 'all' ? current : stages.find(s => s.id === stage), next = projectNextPlan(value, 'all');
  const lastPage = Math.max(0, Math.ceil(stages.length / 6) - 1), visiblePage = Math.min(page, lastPage);
  if (value.project.stages.status !== 'ready') return <p className="dv-notice" role="status">阶段计划暂未能完整读取，可重新读取项目重试。</p>;
  if (!stages.length) return null;
  const totalHours = (key: 'plannedHours' | 'effectiveHours') => stages.every(s => s[key] !== null) ? stages.reduce((n, s) => n + s[key]!, 0) : null;
  const tasks = selected && value.tasks.status === 'ready' ? value.tasks.data.filter(t => t.stageId === selected.id) : null;
  const delta = selected?.plannedHours !== null && selected?.effectiveHours !== null && selected ? Math.round((selected.effectiveHours - selected.plannedHours) * 100) / 100 : null;
  return <section className="dv-delivery" aria-label="项目交付路径">
    <header className="dv-heading"><div><h2>{title}</h2><span>{stages.length} 个阶段 · {stages.filter(s => s.done === true).length} 个已完成</span></div><Hint label="交付路径口径">阶段按原计划日期排列，可能并行，不代表前后依赖；阶段数量不代替ERP进度率。计划和生效工时分别汇总，未知不补零。</Hint></header>
    <div className="dv-summary">
      <div><span>当前交付</span><strong>{current?.name ?? '当前阶段未提供'}</strong><small>{current ? stageTiming(current, value.asOfDate).label : '以 ERP 当前阶段为准'}</small></div>
      <div><span>下一原计划节点</span>{next ? <><strong>{next.date}</strong>{open ? <Button variant="link" onClick={() => open(next.sourceId)}>{next.title}<Icon name="arrow-up-right" /></Button> : <small>{next.title}</small>}</> : <><strong>—</strong><small>暂无未来计划节点</small></>}</div>
      <div><span>阶段累计生效 / 原计划</span><strong>{hours(totalHours('effectiveHours'))}<i> / {hours(totalHours('plannedHours'))}</i></strong><small>累计工时，非剩余工作量</small></div>
    </div>
    <div className="dv-scope-actions" role="group" aria-label="交付阶段范围"><button type="button" value="all" aria-pressed={stage === 'all'} onClick={() => changeStage('all')}>全部阶段</button><button type="button" value="unassigned" aria-pressed={stage === 'unassigned'} onClick={() => changeStage('unassigned')}>未关联阶段</button></div>
    <div className="dv-phases">{stages.slice(visiblePage * 6, (visiblePage + 1) * 6).map((item) => {
      const timing = stageTiming(item, value.asOfDate), isCurrent = current?.id === item.id;
      return <article key={item.id} className={`dv-phase ${timing.kind}${isCurrent ? ' is-current' : ''}${stage === item.id ? ' is-selected' : ''}`}>
        <div className="dv-phase-top"><button type="button" className="dv-phase-mark dv-phase-select" value={item.id} aria-label={`选择${item.name}阶段`} aria-pressed={stage === item.id} onClick={() => changeStage(stage === item.id ? 'all' : item.id)}><Icon name={item.done === true ? 'check' : isCurrent ? 'flag' : 'circle'} /></button>{isCurrent && <span className="dv-current">ERP 当前</span>}</div>
        <EntityPreview title={item.name} rows={[
          ['执行状态', timing.label], ['原计划开始', item.plannedStart ?? '—'], ['原计划结束', item.plannedFinish ?? '—'], ['实际完成', item.actualFinish ?? '—'], ['原计划工时', hours(item.plannedHours)], ['累计生效工时', hours(item.effectiveHours)], ['成果提交', item.submittedCount === null ? '—' : `${item.submittedCount} 份`],
        ]} action={open ? () => open(`stage:${item.id}`) : undefined} actionLabel="查看阶段记录"><Button variant="link" onClick={() => changeStage(stage === item.id ? 'all' : item.id)}>{item.name}</Button></EntityPreview>
        <span className={`dv-status ${timing.kind}`}>{timing.label}</span><PhaseDates start={item.plannedStart} finish={item.plannedFinish} />
      </article>;
    })}</div>
    {lastPage > 0 && <div className="dv-pagination"><span>阶段 {visiblePage * 6 + 1}—{Math.min((visiblePage + 1) * 6, stages.length)} / {stages.length}</span><div><Button variant="outline" disabled={!visiblePage} onClick={() => setPage(visiblePage - 1)}>上页交付阶段</Button><Button variant="outline" disabled={visiblePage === lastPage} onClick={() => setPage(visiblePage + 1)}>下页交付阶段</Button></div></div>}
    {selected && <div className="dv-selected-stage">
      <header><div><span>{stage === 'all' ? '当前阶段详情' : '所选阶段详情'}</span><h3>{selected.name}</h3></div><span className={`dv-status ${stageTiming(selected, value.asOfDate).kind}`}>{stageTiming(selected, value.asOfDate).label}</span></header>
      <dl><div><dt>原计划结束</dt><dd>{selected.plannedFinish ?? '—'}<span>实际完成 {selected.actualFinish ?? '—'}</span></dd></div><div><dt>工时差额<Hint label="阶段工时差额">累计生效减原计划；0小时不证明没有工作，未提供时不可比较。</Hint></dt><dd className={delta !== null && delta > 0 ? 'dv-overrun' : undefined}>{delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta.toLocaleString('zh-CN')} 小时`}<span>生效减计划</span></dd></div><div><dt>阶段任务</dt><dd>{tasks ? `${tasks.filter(t => t.done === true).length} / ${tasks.length}` : '—'}<span>明确完成 / 已读任务</span></dd></div><div><dt>成果提交</dt><dd>{selected.submittedCount === null ? '—' : `${selected.submittedCount} 份`}<span>{selected.requiresDeliverable === null ? '要求未提供' : selected.requiresDeliverable ? '要求提交 · 不代表已验收' : '未要求必须提交'}</span></dd></div></dl>
      {selected.outcome && <p className="dv-outcome">{selected.outcome}</p>}
      {(open || tab || stage !== 'all') && <div className="dv-actions">{open && <Button variant="link" onClick={() => open(`stage:${selected.id}`)}>查看所选阶段记录<Icon name="arrow-up-right" /></Button>}{tab && <><Button variant="link" onClick={() => tab('tasks', selected.id)}>本阶段任务</Button><Button variant="link" onClick={() => tab('results', selected.id)}>本阶段汇报与成果</Button></>}{stage !== 'all' && <Button variant="ghost" onClick={() => changeStage('all')}>查看整个项目</Button>}</div>}
    </div>}
  </section>;
}
