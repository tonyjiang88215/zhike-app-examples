import type { ConversationReference, PreparedConversationReference } from '@77-zhike/app-sdk/ui';
import {parseOperatingQuery} from './operating-analysis.js';
import { projectEvidence, type ProjectWorkbench } from './project-workbench.js';
import { projectSourceIds, type ProjectAnalysisInput } from './project-analysis.js';

export type ProjectChatSource = { id: string; label: string; kind: 'stage' | 'task' | 'report' | 'deliverable'; stageId: string | null; description: string };
/** 只搜索当前已读目录；不解析用户的自然语言意图，也不携带业务原文。 */
export function projectChatSources(value: ProjectWorkbench, query = ''): ProjectChatSource[] {
  const stageName = (id: string | null) => value.project.stages.status === 'ready' ? value.project.stages.data.find(s => s.id === id)?.name || '未关联阶段' : '阶段暂不可读';
  const items: ProjectChatSource[] = [
    ...(value.project.stages.status === 'ready' ? value.project.stages.data.map(s => ({ id: `stage:${s.id}`, label: s.name, kind: 'stage' as const, stageId: s.id, description: `阶段 · ${s.plannedStart || '起始未知'}—${s.plannedFinish || '结束未知'}` })) : []),
    ...(value.tasks.status === 'ready' ? value.tasks.data.map(t => ({ id: `task:${t.id}`, label: t.name, kind: 'task' as const, stageId: t.stageId, description: `${stageName(t.stageId)} · ${t.owners.join('、') || '未分配人员'}` })) : []),
    ...(value.reports.status === 'ready' ? value.reports.data.map(r => ({ id: `report:${r.id}`, label: `${r.author || '未署名'} · ${r.date || '无日期'} 执行汇报`, kind: 'report' as const, stageId: r.stageId, description: `${stageName(r.stageId)} · ${r.code || r.id}` })) : []),
    ...(value.deliverables.status === 'ready' ? value.deliverables.data.map(d => ({ id: `deliverable:${d.id}`, label: d.name, kind: 'deliverable' as const, stageId: d.stageId, description: `${stageName(d.stageId)} · ${d.submittedAt || '提交日期未知'} · 成果提交` })) : []),
  ];
  const q = query.trim().toLocaleLowerCase();
  return q ? items.filter(item => `${item.label} ${item.description}`.toLocaleLowerCase().includes(q)) : items;
}
export function projectSourceReference(value: ProjectWorkbench, id: string): ConversationReference {
  const source = projectChatSources(value).find(s => s.id === id);
  if (!source) throw new Error('project_chat_reference_changed');
  return { id: 'project-source', type: 'project-source', label: source.label, value: { projectId: value.project.id, sourceId: source.id } };
}
export function projectAnalysisRequest(value: ProjectAnalysisInput): ProjectAnalysisInput {
  if (!value || !['progress', 'delays', 'effort'].includes(value.view) || typeof value.projectId !== 'string' || !value.projectId.length) throw new Error('project_chat_reference_changed');
  if (value.stage !== undefined && (typeof value.stage !== 'string' || value.stage.length > 100) || value.period !== undefined && !['7d', '30d', 'all'].includes(value.period) || value.level !== undefined && !['stage', 'task'].includes(value.level) || value.presentation !== undefined && !['table', 'chart'].includes(value.presentation) || value.groupBy !== undefined && value.groupBy !== 'owner' || value.onlyOverPlan !== undefined && typeof value.onlyOverPlan !== 'boolean' || value.ownerId !== undefined && (typeof value.ownerId !== 'string' || value.ownerId.length > 100) || value.offset !== undefined && (!Number.isSafeInteger(value.offset) || value.offset < 0 || value.offset > 5000 || value.offset % 12)) throw new Error('project_chat_reference_changed');
  const { projectId, stage, period, view, level, onlyOverPlan, offset, ownerId, groupBy, presentation } = value;
  return { projectId, stage, period, view, level, onlyOverPlan, offset, ownerId: ownerId || undefined, groupBy, presentation, sourceIds: projectSourceIds(value.sourceIds) };
}
/** 引用是明确的用户选择，不是事实或授权；忽略前端传来的名称与数字快照。 */
export function prepareProjectReferences(value: ProjectWorkbench, references: readonly ConversationReference[]): PreparedConversationReference[] {
  if (references.length > 2 || new Set(references.map(r => r.id)).size !== references.length) throw new Error('project_chat_reference_changed');
  return references.map(ref => {
    if (ref.value.projectId !== value.project.id) throw new Error('project_chat_reference_changed');
    if (ref.type === 'project-source' && ref.id === 'project-source') {
      const source = projectChatSources(value).find(s => s.id === ref.value.sourceId);
      if (!source) throw new Error('project_chat_reference_changed');
      return { ...projectSourceReference(value, source.id), revision: value.readAt, snapshot: { projectId: value.project.id, sourceId: source.id, kind: source.kind, stageId: source.stageId, label: source.label } };
    }
    if (ref.type === 'project-analysis' && ref.id === 'project-analysis-request') {
      const request = projectAnalysisRequest(ref.value as unknown as ProjectAnalysisInput);
      if (request.stage && !['all', 'unassigned'].includes(request.stage) && (value.project.stages.status !== 'ready' || !value.project.stages.data.some(s => s.id === request.stage)) || request.sourceIds?.some(id => !projectEvidence(value).some(s => s.id === id)) || request.ownerId && (value.tasks.status !== 'ready' || !value.tasks.data.some(t => t.assignees.some(p => p.id === request.ownerId)))) throw new Error('project_chat_reference_changed');
      const snapshot = JSON.parse(JSON.stringify(request));
      return { id: ref.id, type: ref.type, label: '沿用这份结果的范围', value: snapshot, revision: 'project-analysis-v1', snapshot };
    }
    if(ref.type==='operating-analysis'&&ref.id==='operating-analysis-request'){
      const query=parseOperatingQuery(ref.value);if(query.projectId!==value.project.id||query.accountId||query.independentOnly)throw new Error('project_chat_reference_changed');
      const snapshot=JSON.parse(JSON.stringify(query));return {id:ref.id,type:ref.type,label:'当前项目经营范围',value:snapshot,revision:query.snapshot??'current',snapshot};
    }
    throw new Error('project_chat_reference_changed');
  });
}
