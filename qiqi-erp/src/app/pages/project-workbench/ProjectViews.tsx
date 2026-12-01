import {WorkbenchSearch as SearchInput} from '../../workbench-search.js';
import React, { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn, FilterSelect } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import {EntityPreview,Hint} from '../../workbench-ui.js';
import { useProjectEvent } from './useProjectEvent.js';
import { ProjectRows } from './ProjectRows.js';
import { financeSourceTotals, matchesProjectStage, orderedProjectStages } from './project-display.js';
import type { StageViewProps } from './ProjectStageScope.js';
import { stageTiming } from './delivery.js';
import readFinance from '../../../server/functions/read-project-finance.server';
import { projectEvidence, type ProjectEvidence, type ProjectFinance, type ProjectFinanceEntry, type ProjectSource, type ProjectTab, type ProjectWorkbench } from '../../../shared/project-workbench.js';

export function SourceState({ source, label }: { source: ProjectSource<unknown>; label: string }) { return source.status === 'unavailable' ? <p className="pw-availability" role="status">{label}暂不可读，未按零处理。可刷新当前项目重试。</p> : null; }
type ViewProps = { value: ProjectWorkbench; open: (id: string) => void; tab: (value: ProjectTab, stage?: string) => void; meeting: () => void } & StageViewProps;
export { ProjectOverview } from './ProjectOverview.js';
export type ProjectTasksState = { query: string; execution: string; page: number };
export function ProjectTasks({ value, open, stage, state, change }: Pick<ViewProps, 'value' | 'open' | 'stage'> & { state: ProjectTasksState; change: (value: ProjectTasksState) => void }) {
  const { page, query, execution } = state;
  const executionChange = useProjectEvent((value: string) => change({ ...state, execution: value, page: 0 }));
  const queryChange = useProjectEvent((query: string) => change({ ...state, query, page: 0 }));
  const setPage = (page: number) => change({ ...state, page });
  const all = value.tasks.status === 'ready' ? value.tasks.data : [], stages = orderedProjectStages(value.project);
  const tasks = all.filter(task => {
    const stageMatch = matchesProjectStage(stage, task.stageId);
    const stateMatch = execution === 'all' || execution === 'overdue' && stageTiming(task, value.asOfDate).kind === 'overdue' || execution === 'open' && task.done === false || execution === 'done' && task.done === true || execution === 'unknown' && task.done === null;
    return stageMatch && stateMatch && `${task.name} ${task.owners.join(' ')}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  }).sort((a, b) => (a.plannedFinish ?? '9999').localeCompare(b.plannedFinish ?? '9999'));
  const last = Math.max(0, Math.ceil(tasks.length / 20) - 1), current = Math.min(page, last);
  type Task=(typeof tasks)[number];
  const columns:DataTableColumn<Task>[]=[
    {id:'task',headerName:'任务',flex:3,minWidth:220,resizable:true,cellRenderer:({data:t})=><><EntityPreview title={t.name} rows={[['人员',t.owners.join('、')||'—'],['原计划开始',t.plannedStart??'—'],['原计划结束',t.plannedFinish??'—'],['资源计划工时',t.plannedHours??'—'],['生效工时',t.effectiveHours??'—']]} action={()=>open(`task:${t.id}`)} actionLabel="查看任务"><Button variant="link" onClick={()=>open(`task:${t.id}`)}>{t.name}</Button></EntityPreview><small>原计划开始 {t.plannedStart??'未提供'}</small></>},
    {id:'stage',headerName:'所属阶段',flex:1.5,minWidth:160,resizable:true,cellRenderer:({data:t})=>stages.find(s=>s.id===t.stageId)?.name??(t.stageId?'阶段资料不可读':'未关联阶段')},
    {id:'owners',headerName:'人员',flex:1,minWidth:120,resizable:true,cellRenderer:({data:t})=>t.owners.join('、')||'未提供'},
    {id:'finish',headerName:'原计划结束',width:150,resizable:true,cellRenderer:({data:t})=>t.plannedFinish??'未提供'},
    {id:'status',headerName:'执行',flex:1,minWidth:145,resizable:true,cellRenderer:({data:t})=>{const timing=stageTiming(t,value.asOfDate);return <span className={`pw-timing ${timing.kind}`}>{timing.label}</span>;}},
    {id:'effort',headerName:'资源计划 / 生效工时',flex:1.5,minWidth:200,resizable:true,cellRenderer:({data:t})=><>{t.plannedHours??'未提供'} / {t.effectiveHours??'未提供'} 小时</>}
  ];
  return <section><div className="pw-section-heading"><h2>计划与任务</h2><small>{value.tasks.status === 'ready' ? (all.length ? `${tasks.length} 项匹配 / 项目共 ${all.length} 项 · ${tasks.filter(t => t.done === true).length} 项明确完成` : '项目共 0 项任务') : '任务来源暂不可读'}</small></div><SourceState source={value.tasks} label="任务" />{value.tasks.status === 'ready' && <>
    <div className="pw-task-controls"><div className="pw-select-label">执行<FilterSelect label="任务执行筛选" value={execution} onValueChange={executionChange} options={[{ value: 'all', label: '全部执行状态' }, { value: 'overdue', label: '已逾期' }, { value: 'open', label: '明确未完成' }, { value: 'done', label: '已完成' }, { value: 'unknown', label: '状态待核对' }]} /></div><div className="pw-search"><SearchInput label="筛选项目任务" placeholder="任务或人员" value={query} onValueChange={queryChange} /></div></div>
    <DataTable tableId="project-tasks" label="项目任务" virtualization={{enabled:Math.min(20,tasks.length-current*20)>6}} source={{kind:'complete',rows:tasks.slice(current*20,(current+1)*20),status:'ready'}} columns={columns} getRowId={t=>t.id} defaultState={{pinning:{start:['task'],end:[]}}}/>

    {last > 0 && <div className="pw-pagination"><small>匹配 {tasks.length} / {all.length} 项 · 第 {current + 1} / {last + 1} 页</small><div><Button variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>上页任务</Button><Button variant="outline" disabled={current === last} onClick={() => setPage(current + 1)}>下页任务</Button></div></div>}
    {!tasks.length && <p className="pw-empty">{!all.length?'本次读取的项目资料中暂无任务记录。':'当前范围没有匹配任务，可调整阶段、执行状态或搜索条件。'}</p>}<div className="pw-inline-help"><span>按原计划结束日排序</span><Hint label="任务工时与排序口径">未知日期排在后面。资源计划工时来自完整资源工期与项目换算率，未提供时不按日期估算；生效工时为累计记录。</Hint></div></>}</section>;
}
export function ProjectResults({ value, open, stage }: Pick<ViewProps, 'value' | 'open' | 'stage'>) {
  const stageMatch = (id: string | null) => matchesProjectStage(stage, id);
  const reports = value.reports.status === 'ready' ? value.reports.data.filter(r => stageMatch(r.stageId)).sort((a, b) => (b.date ?? '0000').localeCompare(a.date ?? '0000')) : [];
  const deliverables = value.deliverables.status === 'ready' ? value.deliverables.data.filter(d => stageMatch(d.stageId)).sort((a, b) => (b.submittedAt ?? '0000').localeCompare(a.submittedAt ?? '0000')) : [];
  const stageName = (id: string | null) => value.project.stages.status === 'ready' ? value.project.stages.data.find(s => s.id === id)?.name ?? '未关联阶段' : '阶段资料不可读';
  return <><div className="pw-record-controls"><small>按最新日期排列 · 日期缺失的记录保留在末尾</small></div><div className="pw-result-columns">
    <section><div className="pw-section-heading"><h2>执行汇报</h2><small>{value.reports.status === 'ready' ? `${reports.length} 条` : '不可读'}</small></div><SourceState source={value.reports} label="执行汇报" />{value.reports.status === 'ready' && <><ProjectRows key={stage} items={reports} label="汇报" render={r => <article className="pw-original-record" key={r.id}><h3><EntityPreview title={r.code||'项目执行汇报'} rows={[['汇报人',r.author||'—'],['业务日期',r.date??'—'],['所属阶段',stageName(r.stageId)]]} action={()=>open(`report:${r.id}`)} actionLabel="查看原汇报">{r.code||'项目执行汇报'}</EntityPreview></h3><small>{stageName(r.stageId)} · {r.date ?? '日期未提供'} · {r.author || '汇报人未提供'}</small><p className="pw-record-body">{r.text || '执行说明未提供'}</p><Button variant="link" onClick={() => open(`report:${r.id}`)}>查看原汇报</Button></article>} />{!reports.length && <p className="pw-empty">此范围内暂无执行汇报。</p>}</>}</section>
    <section><div className="pw-section-heading"><h2>成果提交记录</h2><small>{value.deliverables.status === 'ready' ? `${deliverables.length} 条` : '不可读'}</small></div><SourceState source={value.deliverables} label="成果" />{value.deliverables.status === 'ready' && <><ProjectRows key={stage} items={deliverables} label="成果" render={d => <article className="pw-original-record" key={d.id}><h3><EntityPreview title={d.name} rows={[['提交人',d.author||'—'],['提交日期',d.submittedAt??'—'],['附件数量',d.attachments??'—']]} action={()=>open(`deliverable:${d.id}`)} actionLabel="查看成果">{d.name}</EntityPreview></h3><small>{stageName(d.stageId)} · {d.submittedAt ?? '提交日期未提供'} · {d.author || '提交人未提供'}</small><p>{d.text || '成果说明未提供'}</p><Button variant="link" onClick={() => open(`deliverable:${d.id}`)}>查看成果记录</Button></article>} />{!deliverables.length && <p className="pw-empty">此范围内暂无成果提交记录，不表示没有制作成果。</p>}</>}<div className="pw-inline-help"><span>成果提交记录</span><Hint label="成果提交口径">提交记录不代表客户已认可或完成验收。</Hint></div></section>
  </div></>;
}
const financeLabels: Record<string, string> = { contract: '直接关联合同（含税）', income: '已确认收入（无税）', receipt: '已登记回款', labor: '生效工时成本', reimburse: '报销明细', corporate: '对公报销明细', payable: '应付明细（无税）', allocation: '分摊明细（无税）', budget: '人工预算 · 按版本' };
function FinanceSourceSummary({ kind, source }: { kind: string; source: ProjectSource<ProjectFinanceEntry[]> }) {
  if (source.status === 'ready' && !source.data.length) return null;
  if (kind === 'budget') return <p className="pw-caption">各预算版本独立呈现，不合计。</p>;
  if (source.status !== 'ready') return null;
  const totals = financeSourceTotals(kind, source);
  if (totals === null) return <p className="pw-availability">金额超出可汇总范围，请核对原始明细。</p>;
  return <dl className="pw-finance-totals">{totals.map(total => <div key={total.currency}><dt>{total.currency} 小计<small>{total.count} 条明细</small></dt><dd>{total.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>)}</dl>;
}
export function ProjectFinanceView({ value, open, stage }: { value: ProjectWorkbench; stage: string; open: (source: ProjectEvidence) => void }) {
  const [taskView, setTaskView] = useState<ProjectTasksState>({ query: '', execution: 'all', page: 0 });
  const [result, setResult] = useState<ProjectFinance | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [tasksOpen, setTasksOpen] = useState(false), [scope, setScope] = useState<'funds' | 'cost' | 'budget'>('funds');
  useEffect(() => { if (stage === 'unassigned') setTasksOpen(true); }, [stage]);
  const inspect = (id: string) => { const evidence = projectEvidence(value).find(source => source.id === id); if (evidence) open(evidence); };
  useEffect(() => { let active = true; setResult(null); setError(''); readFinance({ projectId: value.project.id }).then(data => { if (active) { if (data.projectId !== value.project.id) { setError('项目资料不一致，请重新读取。'); return; } setResult(data); } }, () => { if (active) setError('工时与财务资料暂未能读取，请重试。'); }); return () => { active = false; }; }, [value.project.id, attempt]);
  const scopedStages = value.project.stages.status === 'ready' ? orderedProjectStages(value.project).filter(s => matchesProjectStage(stage, s.id)) : [];
  const zeroEffort = scopedStages.length > 0 && scopedStages.every(s => s.plannedHours === 0 && s.effectiveHours === 0);
  const effort = <><div className="pw-section-heading"><h2>阶段投入对照</h2><small>计划工时与累计生效工时 · 差额为生效减计划</small></div><SourceState source={value.project.stages} label="阶段" />{stage === 'unassigned' && <p className="pw-caption">未关联阶段的任务投入见下方明细，不能归入某个阶段。</p>}{value.project.stages.status === 'ready' && <div className="pw-stage-effort-ledger"><div className="pw-stage-effort-labels"><span>阶段</span><span>原计划</span><span>累计生效</span><span>差额</span></div><ProjectRows key={stage} items={orderedProjectStages(value.project).filter(s => matchesProjectStage(stage, s.id))} label="阶段投入" size={8} render={stage => { const delta = stage.plannedHours !== null && stage.effectiveHours !== null ? Math.round((stage.effectiveHours - stage.plannedHours) * 100) / 100 : null; return <article key={stage.id} className="pw-stage-effort-row"><Button variant="link" onClick={() => inspect(`stage:${stage.id}`)}>{stage.name}</Button><span>{stage.plannedHours ?? '未提供'}{stage.plannedHours !== null ? ' 小时' : ''}</span><span>{stage.effectiveHours ?? '未提供'}{stage.effectiveHours !== null ? ' 小时' : ''}</span><span className={delta !== null && delta > 0 ? 'pw-timing overdue' : ''}>{delta === null ? '不可比较' : `${delta > 0 ? '+' : ''}${delta} 小时`}</span></article>; }} /></div>}</>;
  return <section>{zeroEffort ? <details className="pd-effort-disclosure"><summary>阶段投入：原计划 0 小时 · 累计生效 0 小时 · 展开对照</summary><div>{effort}</div></details> : effort}<div className="pw-task-disclosure"><Button variant="outline" onClick={() => setTasksOpen(!tasksOpen)}><Icon name={tasksOpen ? 'chevron-up' : 'chevron-down'} />{tasksOpen ? '收起任务投入明细' : '展开任务投入明细'}</Button></div>{tasksOpen && <ProjectTasks value={value} stage={stage} open={inspect} state={taskView} change={setTaskView} />}<div className="pw-section-heading pw-finance-heading"><h2>项目收支与已归集投入</h2><small>整个项目 · 不随阶段筛选</small><Button variant="outline" disabled={!result && !error} onClick={() => setAttempt(n => n + 1)}>刷新收支</Button></div><div className="pw-finance-switch" role="group" aria-label="财务来源分类">{([['funds', '合同与回款'], ['cost', '已归集成本'], ['budget', '预算版本']] as const).map(([key, label]) => <Button key={key} variant={scope === key ? 'default' : 'ghost'} onClick={() => setScope(key)}>{label}</Button>)}</div><div className="pw-inline-help"><span>直接关联本项目的有效单据</span><Hint label="项目收支统计口径">不含无法精确归属的合同分项。币种和税口径独立，不合计可能重复的费用、分摊及付款；这里不计算利润。</Hint></div>{error ? <p className="pw-availability" role="alert">{error}</p> : !result ? <p className="pw-loading" role="status">正在读取本项目收支…</p> : <><p className="pw-finance-order">明细沿用 ERP 来源顺序；币种分别小计。</p><div className="pw-finance-sources">{Object.entries(result.sources).filter(([key]) => scope === 'funds' ? ['contract', 'income', 'receipt'].includes(key) : scope === 'budget' ? key === 'budget' : !['contract', 'income', 'receipt', 'budget'].includes(key)).map(([key, source]) => <section key={key} className={source.status === 'ready' && !source.data.length ? 'is-empty' : undefined}><h3>{financeLabels[key] ?? key}</h3><FinanceSourceSummary kind={key} source={source} /><SourceState source={source} label={financeLabels[key] ?? key} />{source.status === 'ready' && <>{<ProjectRows items={source.data} label="明细" size={8} render={entry => <article key={entry.id}><div><Button variant="link" onClick={() => open({ id: `finance:${key}:${entry.id}`, label: entry.name, text: `单据 ${entry.documentId}\n金额 ${entry.currency} ${entry.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}\n${financeLabels[key]}\n日期 ${entry.date ?? '未提供'}`, internalOnly: true })}>{entry.name}</Button><small>{entry.date ?? '日期未提供'}</small></div><strong>{entry.currency} {entry.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></article>} />}{!source.data.length && <p className="pw-caption">本次读取暂无有效明细。</p>}</>}</section>)}</div></>}</section>;
}
