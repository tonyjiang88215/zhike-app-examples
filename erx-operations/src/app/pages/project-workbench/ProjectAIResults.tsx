import React, { createContext, useContext, useEffect, useState } from 'react';
import { DataTable, type DataTableColumn, Chart, MetricReadout, NativeDOM, Stack, type ToolResultView } from '@77-zhike/app-sdk/ui';
import { Button, Icon } from '../../native-ui.js';
import type { AssistantSource } from '../../../shared/project-assistant.js';
import {AnalystContext} from '../operating-workbench/operating-analyst-context.js';
import {OperatingDiagnosisResult} from '../operating-workbench/OperatingDiagnosisResult.js';
import { analysisTitles, analysisNumber, projectAnalysisDisplay, type ProjectAnalysis, type ProjectAnalysisInput } from '../../../shared/project-analysis.js';
import baseStyles from './project-workbench.css?inline';
import styles from './project-ai.css?inline';
import refinementStyles from './project-refinement.css?inline';
import hoverStyles from '../../workbench-ui.css?inline';

export const ProjectAIContext = createContext<{ projectId: string; canSend: boolean; sourceIds: string[]; inspect(id: string): void; ask(text: string, request?: ProjectAnalysisInput): Promise<void> } | null>(null);
const kindNames = { stage: '阶段', task: '任务', report: '汇报', deliverable: '成果', owner: '负责人' } as const;
const afterEvent = (action: () => void) => { setTimeout(action, 0); };
const readTime = (date: string) => new Date(date).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
function OpenProjectSource({ id }: { id: string }) {
  const state = useContext(ProjectAIContext);
  return state?.sourceIds.includes(id) ? <Button variant="link" onClick={() => afterEvent(() => state.inspect(id))}>在项目中查看<Icon name="arrow-up-right" /></Button> : null;
}
function SourceText({ source, close }: { source: AssistantSource; close(): void }) {
  return <section className="pw-ai-source" aria-label="分析依据原文"><header><strong>{source.label}</strong><Button variant="ghost" onClick={close}>收起依据<Icon name="chevron-up" /></Button></header><pre>{source.text}</pre><small>来源 {source.id} · 本次读取内容</small><OpenProjectSource id={source.id} /></section>;
}
function analysisResult(value: ToolResultView['result']): ProjectAnalysis | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'project-analysis-v1' || typeof value.projectId !== 'string' || !['progress', 'delays', 'effort'].includes(String(value.view)) || !Array.isArray(value.metrics) || !Array.isArray(value.rows) || value.rows.length > 12 || !Array.isArray(value.notes)) return null;
  // 结果已由工具outputSchema校验；这里只接受本版本的有界结构。
  const r = value as unknown as ProjectAnalysis;
  return { ...r, owners: r.owners ?? [], ownerId: r.ownerId ?? '', ownerName: r.ownerName ?? '', sourceIds: r.sourceIds ?? [], presentation: r.presentation ?? (r.view === 'effort' ? 'chart' : 'table'), from: r.from ?? null, metrics: r.metrics.map(m => ({ ...m, value: m.value ?? null })), rows: r.rows.map(row => ({ ...row, stageId: row.stageId ?? null, date: row.date ?? null, plannedHours: row.plannedHours ?? null, effectiveHours: row.effectiveHours ?? null, overdueDays: row.overdueDays ?? null })) };
}
export function ProjectAIAnalysisResult(view: ToolResultView) {
  const state = useContext(ProjectAIContext), result = analysisResult(view.result), [selected, setSelected] = useState<string | null>(null), [display, setDisplay] = useState<'chart' | 'table' | null>(null);
  const [expanded, setExpanded] = useState(false);
  if (!state || !result) return null;
  if (result.projectId !== state.projectId) return <NativeDOM label="项目结果范围提示" styles={styles+refinementStyles+hoverStyles}><p role="status">该结果属于其他项目，未展示在当前项目中。请重新询问当前项目。</p></NativeDOM>;
  if (result.presentation === 'evidence' && !expanded) return <NativeDOM label="项目分析依据" styles={baseStyles + styles+refinementStyles+hoverStyles}><div className="pw-ai-read"><Button variant="link" aria-expanded={false} label={`展开${analysisTitles[result.view]}依据`} onClick={() => afterEvent(() => setExpanded(true))}>查看{analysisTitles[result.view]}依据与明细<Icon name="chevron-down" /></Button></div></NativeDOM>;
  const ungroupedCount = result.coverage.ownerGrouping?.ungroupedCount ?? 0;
  const { rows } = result, source = rows.find(r => r.source.id === selected)?.source;
  const canAsk = state.canSend && !view.readOnly;
  const mode = display ?? (result.presentation === 'evidence' ? result.view === 'effort' ? 'chart' : 'table' : result.presentation);
  const { allZero, noNumbers, compact, chartable } = projectAnalysisDisplay(result);
  const incomplete = result.unknownCount > 0 || result.metrics.some(m => m.value === null);
  const units = result.groupBy === 'owner' ? '个负责人分组' : result.level === 'task' ? '项任务' : '个阶段';
  const progressSummary = result.view === 'progress' ? result.metrics.slice(0, 2).filter(m => m.value !== null && m.value > 0).map(m => `${m.label}${analysisNumber(m.value)}${m.unit}`).join('，') : '';
  const compactMessage = ungroupedCount > 0 ? `有${ungroupedCount}项匹配任务没有可分组的人员ID，未归入负责人行。`
    : allZero ? `${result.totalRows}${units}的原计划和累计生效工时记录均为0小时。`
    : noNumbers ? `当前页${rows.length}项的工时数值均未提供，暂不能比较。`
    : result.view === 'effort' ? result.onlyOverPlan ? '当前可判断范围内，没有生效工时超出原计划的记录。' : '当前没有可比较的投入明细。'
    : result.view === 'delays' ? '当前可判断范围内，没有明确逾期的事项。' : `${progressSummary ? `${progressSummary}。` : ''}可读来源中，这个期间没有可列出的有日期记录。`;
  const request = (changes: Partial<ProjectAnalysisInput> = {}): ProjectAnalysisInput => ({ projectId: result.projectId, stage: result.stage, period: result.period, view: result.view, level: result.level, onlyOverPlan: result.onlyOverPlan, ownerId: result.ownerId || undefined, sourceIds: result.sourceIds, groupBy: result.groupBy, presentation: mode, offset: 0, ...changes });
  const follow = (question: string, changes: Partial<ProjectAnalysisInput>) => state.ask(question, request(changes));
  type Row=ProjectAnalysis['rows'][number];
  const columns:DataTableColumn<Row>[]=[
    {id:'source',headerName:'事项 / 来源',flex:3,minWidth:220,resizable:true,cellRenderer:({data:row})=><><small>{kindNames[row.kind]}</small><Button variant="link" label={`查看${row.name}依据`} onClick={()=>setSelected(selected===row.source.id?null:row.source.id)}>{row.name}<Icon name="chevron-down"/></Button>{result.view==='delays'&&row.kind!=='stage'&&<small>{row.owner||'负责人未提供'}</small>}</>},
    ...(result.view==='effort'?([
      {id:'planned',headerName:'原计划',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=>analysisNumber(row.plannedHours)},
      {id:'effective',headerName:'累计生效',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=>analysisNumber(row.effectiveHours)},
      {id:'delta',headerName:'差额',flex:1,minWidth:120,resizable:true,align:'end',cellRenderer:({data:row})=>analysisNumber(row.plannedHours===null||row.effectiveHours===null?null:row.effectiveHours-row.plannedHours)}
    ] satisfies DataTableColumn<Row>[]):([
      {id:'date',headerName:result.groupBy==='owner'?'逾期任务数':result.view==='delays'?'原计划结束':'业务日期',flex:1,minWidth:150,resizable:true,cellRenderer:({data:row})=>row.kind==='owner'?`${row.taskCount??0}项`:row.date??'未提供'},
      {id:'status',headerName:result.groupBy==='owner'?'统计口径':result.view==='delays'?'逾期':'人员',flex:1,minWidth:140,resizable:true,cellRenderer:({data:row})=>row.kind==='owner'?'任务归属':result.view==='delays'?row.overdueDays===null?'未知':`${row.overdueDays}天`:row.owner||'未提供'}
    ] satisfies DataTableColumn<Row>[]))
  ];
  return <Stack gap="none" style={{ minWidth: 0, maxWidth: '100%' }}><NativeDOM label="项目分析范围" styles={styles+refinementStyles+hoverStyles}><section className="pw-ai-analysis">
    {result.presentation === 'evidence' && <Button variant="link" aria-expanded={true} onClick={() => afterEvent(() => setExpanded(false))}>收起分析依据<Icon name="chevron-up" /></Button>}
    <header><h3>{analysisTitles[result.view]}</h3><span>{result.stageName}{result.ownerName ? ` · ${result.ownerName}` : ''}{result.onlyOverPlan ? ' · 仅超原计划' : ''}{result.view === 'effort' ? ` · 按${result.groupBy === 'owner' ? '负责人' : result.level === 'stage' ? '阶段' : '任务'}` : ''}</span></header>
    {compact && <p className="pw-ai-empty-result" role="status">{compactMessage}{incomplete && !noNumbers ? ' 部分资料不完整，无法确认全部结果。' : ''}</p>}
    </section></NativeDOM>
    {!compact && <Stack direction="row" gap="small" wrap>{result.metrics.map(m => <Stack key={m.label} style={{ flexGrow: 1, minWidth: 90 }}><MetricReadout label={m.label} value={m.value === null ? '未知' : analysisNumber(m.value)} unit={m.value === null ? undefined : m.unit} emphasis="supporting" tone="neutral" /></Stack>)}</Stack>}
    {chartable && <NativeDOM label="分析展示方式" styles={baseStyles + styles+refinementStyles+hoverStyles}><div className="pw-ai-expression" aria-label="结果展示方式"><Button variant={mode === 'table' ? 'secondary' : 'ghost'} aria-pressed={mode === 'table'} onClick={() => afterEvent(() => setDisplay('table'))}>表格</Button><Button variant={mode === 'chart' ? 'secondary' : 'ghost'} aria-pressed={mode === 'chart'} onClick={() => afterEvent(() => setDisplay('chart'))}>图表</Button></div></NativeDOM>}
    {chartable && mode === 'chart' && <Chart label={result.view === 'effort' ? `${result.level === 'task' ? '任务' : '阶段'}计划与累计生效工时（${result.stageName}，小时）` : result.groupBy === 'owner' ? '负责人超期任务数' : '事项超期天数'} variant="bar" height={200} format="number" data={{ labels: rows.map(r => r.name), series: result.view === 'effort' ? [{ id: 'planned', label: '原计划（小时）', values: rows.map(r => r.plannedHours) }, { id: 'effective', label: '累计生效（小时）', values: rows.map(r => r.effectiveHours) }] : [{ id: 'late', label: result.groupBy === 'owner' ? '超期任务（项）' : '超过原计划（天）', values: rows.map(r => result.groupBy === 'owner' ? r.taskCount ?? null : r.overdueDays) }] }} onSelect={({ index }) => { if (rows[index]) afterEvent(() => setSelected(rows[index]!.source.id)); }} />}
    <NativeDOM label="项目分析明细与依据" styles={baseStyles + styles+refinementStyles+hoverStyles + ':host{background:transparent}'}><section className="pw-ai-analysis">
    {result.view === 'progress' && !compact && <p className="pw-ai-range">记录期间：{result.from ? `${result.from}—${result.to}` : `全部已读日期，截至 ${result.to}`}</p>}
    {rows.length ? <details className="pw-ai-detail" open={!compact && (mode === 'table' || !chartable)}><summary>查看{result.view === 'progress' ? '记录' : '明细'} · {result.offset + 1}—{result.offset + rows.length} / {result.totalRows} 项<Icon name="chevron-down" /></summary>
      <DataTable key={result.view} tableId="project-analysis-evidence" virtualization={{enabled:rows.length>6}} label={analysisTitles[result.view]} source={{kind:'complete',rows,status:'ready'}} columns={columns} getRowId={row=>row.source.id} defaultState={{pinning:{start:['source'],end:[]}}}/>
    </details> : null}
    {rows.length > 0 && ungroupedCount > 0 && <p className="pw-ai-data-gap">另有{ungroupedCount}项匹配任务没有可分组的人员ID，已保留在任务总计中，未归入负责人行。</p>}
    {source && <SourceText source={source} close={() => afterEvent(() => setSelected(null))} />}
    <footer className={compact ? 'pw-ai-result-footer compact' : 'pw-ai-result-footer'}><details className="pw-ai-method"><summary><Icon name="chevron-right" />口径与来源</summary><div className="pw-ai-method-body"><p>{result.scopeSummary}</p>{result.notes.map((note, i) => <p key={i}>{note}</p>)}{result.view === 'progress' && (result.undatedExcluded > 0 || result.futureExcluded > 0) && <p>另有 {result.undatedExcluded} 条无日期、{result.futureExcluded} 条晚于观察日的记录，未计入本期。</p>}<p>观察日 {result.asOfDate} · 读取于 {readTime(result.readAt)}（上海）</p></div></details>
    <div className="pw-ai-followups">{compact && result.view === 'effort' && result.onlyOverPlan && <Button variant="link" disabled={!canAsk} onClick={() => follow('取消超原计划筛选，查看当前范围的全部投入。', { onlyOverPlan: false })}>查看全部投入<Icon name="arrow-right" /></Button>}{ungroupedCount > 0 && <Button variant={compact ? 'link' : 'outline'} disabled={!canAsk} onClick={() => follow('取消负责人分组，按任务查看这份结果，保留原指标和阶段范围。', { groupBy: undefined, level: 'task' })}>取消分组看任务</Button>}{!compact && result.view === 'effort' && !result.onlyOverPlan && <Button variant="outline" disabled={!canAsk} onClick={() => follow('只看生效工时超出原计划的部分。', { onlyOverPlan: true })}>只看超出的</Button>}{!compact && result.view === 'effort' && result.level === 'stage' && <Button variant="outline" disabled={!canAsk} onClick={() => follow('保持这份分析的阶段范围，拆到任务看看工时花在哪里。', { level: 'task', sourceIds: [] })}>拆到任务</Button>}{chartable && !result.groupBy && <Button variant="outline" disabled={!canAsk} onClick={() => follow('保持这份结果的指标，按负责人分组看看。', { level: 'task', groupBy: 'owner', sourceIds: [] })}>按负责人看看</Button>}{result.nextOffset !== undefined && <Button variant="outline" disabled={!canAsk} onClick={() => follow('继续查看这份分析的下一页，保持相同范围和口径。', { offset: result.nextOffset })}>查看下一页<Icon name="arrow-right" /></Button>}{!compact && <Button variant="ghost" disabled={!canAsk} onClick={() => follow('请根据这份结果整理内部进展汇报，保留事实与待核实事项，不发送或保存。', {})}>整理内部汇报</Button>}</div></footer>
  </section></NativeDOM></Stack>;
}
export function ProjectAIReadResult(view: ToolResultView) {
  const state = useContext(ProjectAIContext), r = view.result;
  if (!state || !r || typeof r !== 'object' || Array.isArray(r) || r.projectId !== state.projectId || r.audience !== 'internal' || !Array.isArray(r.sources)) return null;
  const sources = r.sources.filter((s): s is { id: string; label: string; text: string } => !!s && typeof s === 'object' && !Array.isArray(s) && typeof s.id === 'string' && typeof s.label === 'string' && typeof s.text === 'string');
  return <NativeDOM label="项目回答依据" styles={styles+refinementStyles+hoverStyles}><details className="pw-ai-read"><summary>查看回答依据 · 本页{sources.length}项{r.nextOffset !== undefined ? ' · 还有后续' : ''}</summary>{Array.isArray(r.scopeNotes) && r.scopeNotes.filter((note): note is string => typeof note === 'string').map((note, index) => <p key={index}>{note}</p>)}{sources.map(s => <details key={s.id}><summary>{s.label}</summary><pre>{s.text}</pre><small>{s.id}</small><OpenProjectSource id={s.id} /></details>)}<p>本次读取：{typeof r.readAt === 'string' ? readTime(r.readAt) : '未提供'}（上海）</p></details></NativeDOM>;
}
function ProjectOperatingResult(view:ToolResultView){
 const state=useContext(ProjectAIContext),context=useContext(AnalystContext),present=context?.presentDiagnosis,r=view.result;
 const valid=!!state&&!!r&&typeof r==='object'&&!Array.isArray(r)&&r.projectId===state.projectId&&['brief','complete'].includes(String(r.phase));
 const active=valid&&!view.readOnly&&typeof context?.activeReceipt==='string'&&r.receipt===context.activeReceipt;
 const inline=!context?.resultPending&&(!active||context?.showProcess);
 useEffect(()=>{if(active&&!context?.showProcess)present?.(view);},[active,context?.showProcess,present,view.result,view.readOnly]);
 if(!valid||!inline)return null;return <OperatingDiagnosisResult {...view}/>;
}
export const projectToolRenderers = { 'investigate-operating':ProjectOperatingResult, 'analyze-project': ProjectAIAnalysisResult, 'read-project': ProjectAIReadResult };
