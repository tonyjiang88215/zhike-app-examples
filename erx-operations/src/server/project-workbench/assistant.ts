import { createCurrentUserErp } from '../erp-api.js';
import { readProjectWorkbench, inputObject, text, reader } from './read.js';
import { financialId } from '../customer-financial-data.js';
import { executionLabel, projectEvidence, type ProjectAudience, type ProjectWorkbench } from '../../shared/project-workbench.js';
import { matchesReviewStage, projectRecentRecords, reviewPeriodWindow, reviewScopeName, type ProjectReviewScope } from '../../shared/project-review.js';
import { parseReviewCandidate, reviewKinds, type AssistantSource, type ReviewKind } from '../../shared/project-assistant.js';
import { projectSourceIds } from '../../shared/project-analysis.js';

import { readProjectResearch, researchSections, researchSourceIds, type ResearchSection } from './research.js';

export { analyzeAssistantProject } from './analysis.js';

function parseScope(r: Record<string, unknown>): { projectId: string } & ProjectReviewScope {
  const projectId = financialId(r.projectId), stage = financialId(r.stage), period = String(r.period);
  if (!['7d', '30d', 'all'].includes(period)) throw new Error('project_ai_period_invalid');
  return { projectId, stage, period: period as ProjectReviewScope['period'] };
}
function excerpt(value: string, length = 1200): string { return value.length > length ? `${value.slice(0, length - 12)}…（原文仅节选）` : value; }
/** 固定用途投影：客户分支不构造内部原文，不能用Prompt或前端隐藏代替。 */
function assistantSources(value: ProjectWorkbench, scope: ProjectReviewScope, audience: ProjectAudience): AssistantSource[] {
  const p = value.project;
  if (!['all', 'unassigned'].includes(scope.stage) && (p.stages.status !== 'ready' || !p.stages.data.some(s => s.id === scope.stage))) throw new Error('project_ai_stage_invalid');
  const result: AssistantSource[] = [{ id: 'project', label: p.name, text: `项目：${p.name}；客户：${p.customer || '未提供'}；负责人：${p.owner || '未提供'}；原计划：${p.plannedStart ?? '未提供'}—${p.plannedFinish ?? '未提供'}。原计划不是重新确认的承诺。` }];
  if (p.stages.status === 'ready' && scope.stage !== 'unassigned') for (const s of p.stages.data) if (matchesReviewStage(scope.stage, s.id)) result.push({ id: `stage:${s.id}`, label: s.name, text: `阶段：${s.name}；原计划：${s.plannedStart ?? '未提供'}—${s.plannedFinish ?? '未提供'}；执行：${executionLabel(s.done, s.status)}；实际完成：${s.actualFinish ?? '未提供'}；成果要求：${s.requiresDeliverable === true ? '必须提交' : '需核对'}；提交数量：${s.submittedCount ?? '未提供'}。提交不等于验收。${audience === 'internal' ? `累计计划工时：${s.plannedHours ?? '未提供'}；累计生效工时：${s.effectiveHours ?? '未提供'}；阶段说明：${s.outcome || '未提供'}` : ''}` });
  const recent = projectRecentRecords(value, scope), dated = new Set(recent.dated.map(r => r.sourceId));
  if (audience === 'internal') {
    const originals = projectEvidence(value);
    if (value.tasks.status === 'ready') for (const t of value.tasks.data) if (matchesReviewStage(scope.stage, t.stageId)) {
      const s = originals.find(s => s.id === `task:${t.id}`); if (s) result.push({ id: s.id, label: s.label, text: `原计划/累计状态，不按记录期间裁剪。${s.text}` });
    }
    for (const s of originals) if (s.id.startsWith('report:') && dated.has(s.id)) result.push({ id: s.id, label: s.label, text: s.text });
  }
  if (value.deliverables.status === 'ready') for (const d of value.deliverables.data) if (dated.has(`deliverable:${d.id}`)) result.push({ id: `deliverable:${d.id}`, label: d.name, text: `成果：${d.name}；提交日期：${d.submittedAt ?? '未提供'}；当前读取未包含验收状态，无法据此确认是否验收。${audience === 'internal' ? `原说明：${d.text || '未提供'}` : ''}` });
  return result.map(s => ({ ...s, text: excerpt(s.text) }));
}
export async function readAssistantProject(input: unknown, audience: ProjectAudience, sharedRead?: ReturnType<typeof reader>) {
  const r = inputObject(input, ['projectId', 'stage', 'period', 'offset', 'sourceIds', ...(audience === 'internal' ? ['section'] : [])]), scope = parseScope(r), offset = r.offset ?? 0;
  const section = r.section ?? 'execution';
  if (section !== 'execution' && !researchSections.includes(section as ResearchSection)) throw new Error('project_ai_section_invalid');
  const selected = section === 'execution' ? projectSourceIds(r.sourceIds) : researchSourceIds(r.sourceIds);
  if (!Number.isSafeInteger(offset) || Number(offset) < 0 || Number(offset) > 5000 || Number(offset) % 12) throw new Error('project_ai_offset_invalid');
  const read = sharedRead ?? reader(await createCurrentUserErp());
  const value = await readProjectWorkbench({ projectId: scope.projectId }, read);
  if (section !== 'execution') {
    if (!['all', 'unassigned'].includes(scope.stage) && (value.project.stages.status !== 'ready' || !value.project.stages.data.some(s => s.id === scope.stage))) throw new Error('project_ai_stage_invalid');
    scope.stage = 'all';
    if (section !== 'overview') scope.period = 'all';
  }
  const execution = assistantSources(value, scope, audience), recent = projectRecentRecords(value, scope);
  const research = section === 'execution' ? null : await readProjectResearch(value, section as ResearchSection, read);
  const current = value.project.stages.status === 'ready' ? value.project.stages.data.find(s => s.id === value.project.currentStageId) : null;
  const executionSummary = { id: 'research:execution', label: '项目执行概况', text: `当前阶段：${current?.name ?? '未提供'}（${value.project.currentStageId ?? '无ID'}）；阶段原计划结束：${current?.plannedFinish ?? '未提供'}；阶段来源：${value.project.stages.status}；${value.project.stages.status === 'ready' ? `已配置${value.project.stages.data.length}个阶段，明确完成${value.project.stages.data.filter(s => s.done === true).length}个。` : ''}任务来源：${value.tasks.status}；${value.tasks.status === 'ready' ? `已读叶子任务${value.tasks.data.length}项，明确未完成${value.tasks.data.filter(t => t.done === false).length}项。` : ''}完成阶段比例不是项目进度百分比；原因需继续核对原文。` };
  const available = research ? [execution[0]!, ...(section === 'overview' ? [executionSummary, ...execution.filter(s => s.id.startsWith('report:') || s.id.startsWith('deliverable:')).slice(0, 3)] : []), ...research.sources] : execution;
  if (selected.some(id => !available.some(s => s.id === id))) throw new Error('project_ai_source_invalid');
  const all = selected.length ? available.filter(s => selected.includes(s.id)) : available;
  if (Number(offset) >= all.length && Number(offset) !== 0) throw new Error('project_ai_offset_invalid');
  const window = reviewPeriodWindow(scope.period, value.asOfDate);
  return { ...scope, ...(research ? { section: research.section, researchCoverage: research.researchCoverage, researchSummary: research.researchSummary, scopeNotes: [...research.scopeNotes, ...(section === 'overview' ? ['概况最多附3条执行记录节选；完整记录和原因需继续核对更多项目资料。'] : [])] } : {}), audience, projectName: value.project.name, stageName: reviewScopeName(value, scope.stage), readAt: value.readAt, asOfDate: value.asOfDate, ...(window.from ? { from: window.from } : {}), to: window.to,
    coverage: { stages: value.project.stages.status, tasks: audience === 'internal' ? value.tasks.status : 'excluded', reports: audience === 'internal' ? value.reports.status : 'excluded', deliverables: value.deliverables.status },
    sources: all.slice(Number(offset), Number(offset) + 12), totalSources: all.length, ...(Number(offset) + 12 < all.length ? { nextOffset: Number(offset) + 12 } : {}),
    undatedExcluded: audience === 'internal' ? recent.undated.length : recent.undated.filter(r => r.kind === 'deliverable').length,
  };
}
export async function suggestAssistantReview(input: unknown, audience: ProjectAudience) {
  const r = inputObject(input, ['projectId', 'stage', 'period', 'kind', 'revision', 'title', 'sections']), scope = parseScope(r), kind = text(r.kind, 30) as ReviewKind;
  if (!Object.hasOwn(reviewKinds, kind) || (audience === 'customer') !== (kind === 'customer')) throw new Error('project_ai_kind_invalid');
  if (!Array.isArray(r.sections) || !r.sections.length || r.sections.length > 6) throw new Error('project_ai_sections_invalid');
  const sections = r.sections.map(raw => {
    const s = inputObject(raw, ['heading', 'body', 'refs']);
    if (!Array.isArray(s.refs) || !s.refs.length || s.refs.length > 8 || s.refs.some(id => typeof id !== 'string' || id.length > 160)) throw new Error('project_ai_source_invalid');
    return { heading: text(s.heading, 80), body: text(s.body, 1600), refs: s.refs as string[] };
  });
  const value = await readProjectWorkbench({ projectId: scope.projectId }), all = assistantSources(value, scope, audience), refs = [...new Set(sections.flatMap(s => s.refs))];
  if (refs.length > 12 || refs.some(id => !all.some(s => s.id === id))) throw new Error('project_ai_source_invalid');
  return parseReviewCandidate({ ...scope, audience, kind, revision: text(r.revision, 100), title: text(r.title, 200), sections, sources: refs.map(id => all.find(s => s.id === id)!), readAt: value.readAt });
}
