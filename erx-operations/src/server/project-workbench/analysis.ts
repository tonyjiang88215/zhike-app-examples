import { readProjectWorkbench, inputObject, type reader } from './read.js';
import { financialId } from '../customer-financial-data.js';
import { projectEvidence } from '../../shared/project-workbench.js';
import { matchesReviewStage, projectRecentRecords, reviewPeriodWindow, reviewScopeName, type ReviewPeriod } from '../../shared/project-review.js';
import type { ProjectAnalysis, ProjectAnalysisRow, ProjectAnalysisView } from '../../shared/project-analysis.js';
import { projectAnalysisDisplay, projectSourceIds } from '../../shared/project-analysis.js';

const metric = (label: string, value: number | null, unit = '项') => ({ label, value, unit });
const round = (n: number) => Math.round(n * 100) / 100;
function sum(rows: ProjectAnalysisRow[], key: 'plannedHours' | 'effectiveHours', available: boolean): number | null {
  return available && rows.every(r => r[key] !== null) ? round(rows.reduce((n, r) => n + r[key]!, 0)) : null;
}
/** 汇总来自当前人员完整可读的ERP投影；模型不提供指标值或图表数值。 */
export async function analyzeAssistantProject(input: unknown, sharedRead?: ReturnType<typeof reader>): Promise<ProjectAnalysis> {
  const { result } = await analyzeProjectData(input, sharedRead);
  const presentation = result.presentation;
  const display = projectAnalysisDisplay(result);
  if ((input as Record<string, unknown>).presentation === undefined) result.presentation = 'evidence';
  const shown = result.presentation === 'evidence' ? '分析事实与可展开依据；尚未在对话直接展开表格或图表'
    : display.allZero ? '全零数值说明：两项工时均已提供，都是可比较的0，差额已计算为0；仅省略全零图表，明细与来源可展开'
    : display.noNumbers ? '本页工时未知说明，未绘制图表，明细与来源可展开'
    : display.compact ? '本次筛选无匹配明细的说明，未绘制图表，来源可展开'
    : presentation === 'chart' && display.chartable ? '图表，明细与来源可展开' : '表格，来源可展开';
  result.notes[0] = `本次实际呈现：${shown}。${result.notes[0]}`;
  return result;
}

/** App完整分组与聊天明细共用一次授权读取；完整集合不进入聊天输出。 */
export async function analyzeProjectData(input: unknown, sharedRead?: ReturnType<typeof reader>): Promise<{ result: ProjectAnalysis; matchingRows: ProjectAnalysisRow[] }> {
  const r = inputObject(input, ['projectId', 'stage', 'period', 'view', 'level', 'onlyOverPlan', 'offset', 'ownerId', 'sourceIds', 'presentation', 'groupBy']);
  const projectId = financialId(r.projectId), stage = financialId(r.stage ?? 'all'), period = String(r.period ?? '7d') as ReviewPeriod;
  const ownerId = r.ownerId === undefined || r.ownerId === '' ? '' : financialId(r.ownerId), sourceIds = projectSourceIds(r.sourceIds);
  const view = String(r.view) as ProjectAnalysisView, level = ownerId || r.groupBy === 'owner' || sourceIds.some(id => id.startsWith('task:')) ? 'task' : String(r.level ?? (stage === 'unassigned' ? 'task' : 'stage')) as 'stage' | 'task', offset = Number(r.offset ?? 0);
  const taskOnly = Boolean(ownerId || r.groupBy) || level === 'task';
  const stageOnly = !taskOnly && r.level === 'stage';
  const presentation = r.presentation ?? (view === 'effort' ? 'chart' : 'table');
  if (!['table', 'chart'].includes(String(presentation)) || r.groupBy !== undefined && r.groupBy !== 'owner' || r.groupBy && view === 'progress') throw new Error('project_ai_analysis_invalid');
  if (!['progress', 'delays', 'effort'].includes(view) || !['7d', '30d', 'all'].includes(period) || !['stage', 'task'].includes(level) || r.onlyOverPlan !== undefined && typeof r.onlyOverPlan !== 'boolean') throw new Error('project_ai_analysis_invalid');
  if (!Number.isSafeInteger(r.offset ?? 0) || offset < 0 || offset > 5000 || offset % 12) throw new Error('project_ai_offset_invalid');
  const value = await readProjectWorkbench({ projectId }, sharedRead), p = value.project;
  const owners = value.tasks.status === 'ready' ? [...new Map(value.tasks.data.flatMap(t => t.assignees).map(p => [p.id, p])).values()] : [];
  if (ownerId && value.tasks.status === 'ready' && !owners.some(p => p.id === ownerId)) throw new Error('project_ai_owner_invalid');
  if (!['all', 'unassigned'].includes(stage) && (p.stages.status !== 'ready' || !p.stages.data.some(s => s.id === stage))) throw new Error('project_ai_stage_invalid');
  const scope = { stage, period }, window = reviewPeriodWindow(period, value.asOfDate), recent = projectRecentRecords(value, scope);
  const evidence = new Map(projectEvidence(value).map(s => [s.id, s]));
  if (sourceIds.some(id => !evidence.has(id))) throw new Error('project_ai_source_invalid');
  const source = (id: string) => { const s = evidence.get(id); if (!s) throw new Error('project_ai_source_invalid'); return { id, label: s.label, text: s.text.length > 1200 ? `${s.text.slice(0, 1185)}…（原文仅节选）` : s.text }; };
  const stageRows: ProjectAnalysisRow[] = p.stages.status === 'ready' && stage !== 'unassigned' ? p.stages.data.filter(s => matchesReviewStage(stage, s.id)).map(s => ({ kind: 'stage', name: s.name, stageId: s.id, owner: '', date: s.plannedFinish, plannedHours: s.plannedHours, effectiveHours: s.effectiveHours, overdueDays: s.done === false && s.plannedFinish && s.plannedFinish < value.asOfDate ? Math.round((Date.parse(value.asOfDate) - Date.parse(s.plannedFinish)) / 86400000) : null, source: source(`stage:${s.id}`) })) : [];
  const tasks = value.tasks.status === 'ready' ? value.tasks.data.filter(t => matchesReviewStage(stage, t.stageId) && (!ownerId || t.assignees.some(p => p.id === ownerId))) : [];
  const stages = p.stages.status === 'ready' && stage !== 'unassigned' ? p.stages.data.filter(s => matchesReviewStage(stage, s.id)) : [];
  const taskRows: ProjectAnalysisRow[] = tasks.map(t => ({ kind: 'task', name: t.name, stageId: t.stageId, owner: t.owners.join('、'), date: t.plannedFinish, plannedHours: t.plannedHours, effectiveHours: t.effectiveHours, overdueDays: t.done === false && t.plannedFinish && t.plannedFinish < value.asOfDate ? Math.round((Date.parse(value.asOfDate) - Date.parse(t.plannedFinish)) / 86400000) : null, source: source(`task:${t.id}`) }));
  const coverage: ProjectAnalysis['coverage'] = { stages: p.stages.status, tasks: value.tasks.status, reports: value.reports.status, deliverables: value.deliverables.status };
  const notes: string[] = [`根项目负责人（当前ERP记录）：${p.owner || '未提供'}；与阶段负责人、任务分派人员分开理解。`], onlyOverPlan = view === 'effort' && r.onlyOverPlan === true;
  let rows: ProjectAnalysisRow[], metrics: ProjectAnalysis['metrics'], unknownCount = 0, ungroupedCount = 0;
  if (view === 'effort') {
    const candidates = level === 'stage' ? stageRows : taskRows;
    if (sourceIds.some(id => !candidates.some(row => row.source.id === id))) throw new Error('project_ai_source_invalid');
    const all = sourceIds.length ? candidates.filter(row => sourceIds.includes(row.source.id)) : candidates, available = (level === 'stage' ? p.stages.status : value.tasks.status) === 'ready';
    unknownCount = all.filter(s => s.plannedHours === null || s.effectiveHours === null).length;
    rows = onlyOverPlan ? all.filter(s => s.plannedHours !== null && s.effectiveHours !== null && s.effectiveHours > s.plannedHours) : all;
    const planned = sum(rows, 'plannedHours', available), effective = sum(rows, 'effectiveHours', available);
    metrics = [metric(`${level === 'stage' ? '阶段' : '任务'}原计划`, planned, '小时'), metric(`${level === 'stage' ? '阶段' : '任务'}累计生效`, effective, '小时'), metric('生效减原计划', planned === null || effective === null ? null : round(effective - planned), '小时')];
    rows.sort((a, b) => (b.effectiveHours === null || b.plannedHours === null ? -Infinity : b.effectiveHours - b.plannedHours) - (a.effectiveHours === null || a.plannedHours === null ? -Infinity : a.effectiveHours - a.plannedHours) || a.source.id.localeCompare(b.source.id));
    notes.push(`本次工时比较范围共${all.length}项，两项工时均已提供${all.length - unknownCount}项、至少一项未提供${unknownCount}项；数值为0的字段也属于已提供。`);
    notes.push(`${level === 'stage' ? '阶段' : '叶子任务'}累计口径，合计不代表项目全部投入；两层分别统计，不相加，记录期间不裁剪。明确0属于已提供的数值，两项均为0可比较为相等、差额0；计划0不影响绝对差额，只是不能计算百分比。未提供值与0分开处理。`);
    if (onlyOverPlan) notes.push('仅列两项工时均已提供、且生效工时超原计划的项目；未知工时单独提示。');
    if (unknownCount) notes.push(`${unknownCount}项工时不完整；缺失不当零，无法提供完整口径的总额。`);
  } else if (view === 'delays') {
    const candidates = [...(!taskOnly ? stageRows : []), ...(!stageOnly ? taskRows : [])];
    if (sourceIds.some(id => !candidates.some(row => row.source.id === id))) throw new Error('project_ai_source_invalid');
    const included = candidates.filter(row => !sourceIds.length || sourceIds.includes(row.source.id));
    const lateStages = included.filter(s => s.kind === 'stage' && s.overdueDays !== null), lateTasks = included.filter(t => t.kind === 'task' && t.overdueDays !== null);
    rows = [...lateStages, ...lateTasks].sort((a, b) => b.overdueDays! - a.overdueDays! || a.source.id.localeCompare(b.source.id));
    unknownCount = [...(!taskOnly ? stages : []), ...(!stageOnly ? tasks : [])].filter(s => (!sourceIds.length || sourceIds.includes(`${tasks.includes(s as typeof tasks[number]) ? 'task' : 'stage'}:${s.id}`)) && (s.done === null || s.done === false && !s.plannedFinish)).length;
    metrics = [...(!taskOnly ? [metric('逾期阶段', p.stages.status === 'ready' ? lateStages.length : null)] : []), ...(!stageOnly ? [metric('逾期任务', value.tasks.status === 'ready' ? lateTasks.length : null)] : [])];
    notes.push('仅统计明确未完成且原计划结束日期早于观察日的事项；阶段与任务可能重叠，不相加。原计划不代表重新确认的承诺。');
    if (unknownCount) notes.push(`${unknownCount}项状态或计划日期不完整，不能判断是否逾期。`);
  } else {
    rows = recent.dated.map(s => ({ kind: s.kind, name: s.title, stageId: s.stageId, owner: s.author, date: s.date, plannedHours: null, effectiveHours: null, overdueDays: null, source: source(s.sourceId) }));
    if (ownerId) rows = rows.filter(row => tasks.some(t => `task:${t.id}` === row.source.id));
    if (sourceIds.length) { if (sourceIds.some(id => !rows.some(row => row.source.id === id))) throw new Error('project_ai_source_invalid'); rows = rows.filter(row => sourceIds.includes(row.source.id)); }
    metrics = [...(!ownerId ? [metric('已完成阶段', p.stages.status === 'ready' ? stages.filter(s => s.done === true).length : null)] : []), metric('明确待完成任务', value.tasks.status === 'ready' ? tasks.filter(t => t.done === false).length : null), metric('期间有日期记录', rows.length, '条')];
    unknownCount = [...stages, ...tasks].filter(s => s.done === null).length;
    notes.push('阶段和任务为当前状态；下列仅为期间内有业务日期的记录，汇报是原作者陈述。当前读取未包含验收状态，无法据此确认是否验收。无记录不代表没有推进。');
  }
  if (stageRows.length) notes.push('本次阶段投影未读取阶段负责人字段，阶段行owner为空是未读取，不是ERP记录为空，不能据此判断未分派。');
  for (const key of ['stages', 'tasks', 'reports', 'deliverables'] as const) if (coverage[key] === 'unavailable') notes.push(`${({ stages: '阶段', tasks: '任务', reports: '汇报', deliverables: '成果' })[key]}来源暂不可读，不能按零判断。`);
  if (p.stages.status === 'ready') notes.unshift(`ERP项目阶段目录完整读取，共${p.stages.data.length}个阶段${p.stages.data.length === 1 ? '；项目只配置了这一个阶段，没有其他已配置阶段可作投入比较' : ''}。未记录的工作不能推断为零投入。`);
  if (view === 'progress' && Object.values(coverage).some(v => v === 'unavailable')) metrics[metrics.length - 1]!.label = '可读来源期间记录';
  if (r.groupBy === 'owner') {
    const matched = rows;
    const assigned = new Set(tasks.filter(task => task.assignees.length > 0).map(task => `task:${task.id}`));
    ungroupedCount = matched.filter(row => !assigned.has(row.source.id)).length;
    coverage.ownerGrouping = { ungroupedCount };
    rows = owners.filter(person => !ownerId || person.id === ownerId).flatMap(person => {
      const owned = matched.filter(row => tasks.find(t => `task:${t.id}` === row.source.id)?.assignees.some(p => p.id === person.id));
      if (!owned.length) return [];
      const plannedHours = sum(owned, 'plannedHours', true), effectiveHours = sum(owned, 'effectiveHours', true);
      return [{ kind: 'owner' as const, ownerId: person.id, name: person.name, owner: person.name, taskCount: owned.length, stageId: null, date: null, plannedHours, effectiveHours, overdueDays: null, source: { id: `owner:${person.id}`, label: `${person.name}负责的任务`, text: `任务归属汇总，不是个人填报工时。${owned.length}项已读任务：${owned.map(row => `${row.name}（${row.source.id}）`).join('、')}`.slice(0, 1200) } }];
    }).sort((a, b) => view === 'effort' ? (b.effectiveHours ?? -Infinity) - (a.effectiveHours ?? -Infinity) : b.taskCount - a.taskCount);
    notes.push('按ERP分派人员ID分组；同名人员分别列示。多人任务分别列入相关负责人，各组不得重复相加，任务数量不代表人员负荷。');
    if (ungroupedCount) notes.push(`${ungroupedCount}项匹配任务没有可分组的人员ID，保留在上方任务总计中，未归入负责人行。`);
  }
  if (ownerId) notes.push(`仅筛选${owners.find(p => p.id === ownerId)?.name || '所选人员'}负责的任务；所列工时是任务累计值，不是个人填报工时。`);
  if (offset >= rows.length && offset !== 0) throw new Error('project_ai_offset_invalid');
  const scopeSummary = view === 'effort' ? level === 'task' ? '仅统计当前范围内已读叶子任务的累计工时，不代表阶段或项目的全部投入。' : '当前范围内的阶段累计工时，不按记录期间裁剪；未提供的阶段不能推断为零投入。' : view === 'delays' ? taskOnly ? '仅核对当前范围内任务的原计划与明确执行状态。' : stageOnly ? '仅核对当前范围内阶段的原计划与明确执行状态。' : '按原计划和当前明确执行状态核对；阶段与任务分别计数。' : '期间内可读的有日期业务记录；阶段和任务计数为当前状态。';
  const result: ProjectAnalysis = { type: 'project-analysis-v1', projectId, projectName: p.name, projectStageCount: p.stages.status === 'ready' ? p.stages.data.length : null, scopeSummary, stage, stageName: reviewScopeName(value, stage), period, ...window, view, level, onlyOverPlan, ownerId, ownerName: owners.find(p => p.id === ownerId)?.name || '', sourceIds, ...(r.groupBy ? { groupBy: 'owner' } : {}), presentation: presentation as ProjectAnalysis['presentation'], owners: owners.slice(0, 100), readAt: value.readAt, asOfDate: value.asOfDate, coverage, metrics, rows: rows.slice(offset, offset + 12), totalRows: rows.length, offset, ...(offset + 12 < rows.length ? { nextOffset: offset + 12 } : {}), unknownCount, undatedExcluded: recent.undated.length, futureExcluded: recent.future.length, notes, stages: p.stages.status === 'ready' ? p.stages.data.slice(0, 50).map(s => ({ id: s.id, name: s.name })) : [] };
  return { result, matchingRows: rows };
}
