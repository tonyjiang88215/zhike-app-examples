import type { ReviewPeriod } from './project-review.js';
import type { ProjectAudience } from './project-workbench.js';

export const reviewKinds = { weekly: '项目周报', review: '内部复盘', customer: '客户进展草稿', delivery: '阶段交付核对' } as const;
export type ReviewKind = keyof typeof reviewKinds;
export type AssistantScope = { projectId: string; stage: string; period: ReviewPeriod; kind: ReviewKind; audience: ProjectAudience };
export type ReviewSection = { heading: string; body: string; refs: string[] };
export type ReviewDraft = { title: string; sections: ReviewSection[] };
export type AssistantSource = { id: string; label: string; text: string };
export type ReviewCandidate = AssistantScope & ReviewDraft & {
  /** 当前编辑内容的指纹，只作过期检查，不构成权限或保存凭据。 */
  revision: string; sources: AssistantSource[]; readAt: string;
};
export function reviewDraftRevision(draft: ReviewDraft): string {
  const value = JSON.stringify(draft); let a = 2166136261, b = 5381;
  for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ value.charCodeAt(i); }
  return `draft-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}-${value.length.toString(16)}`;
}
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new Error('project_ai_candidate_invalid');
  return value as Record<string, unknown>;
}
function string(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('project_ai_candidate_invalid');
  return value.trim();
}
export function parseReviewCandidate(value: unknown): ReviewCandidate {
  const r = object(value, ['projectId', 'stage', 'period', 'kind', 'audience', 'revision', 'title', 'sections', 'sources', 'readAt']);
  const projectId = string(r.projectId, 100), stage = string(r.stage, 100), revision = string(r.revision, 100), title = string(r.title, 200), readAt = string(r.readAt, 40);
  if (!/^[A-Za-z0-9_-]+$/.test(projectId) || !/^[A-Za-z0-9_-]+$/.test(stage) || !['7d', '30d', 'all'].includes(String(r.period)) || !Object.hasOwn(reviewKinds, String(r.kind)) || !['internal', 'customer'].includes(String(r.audience)) || (r.audience === 'customer') !== (r.kind === 'customer') || !Number.isFinite(Date.parse(readAt))) throw new Error('project_ai_candidate_invalid');
  if (!Array.isArray(r.sources) || !r.sources.length || r.sources.length > 12 || !Array.isArray(r.sections) || !r.sections.length || r.sections.length > 6) throw new Error('project_ai_candidate_invalid');
  const sources = r.sources.map(raw => { const s = object(raw, ['id', 'label', 'text']); return { id: string(s.id, 160), label: string(s.label, 300), text: string(s.text, 1200) }; });
  const ids = new Set(sources.map(s => s.id));
  if (ids.size !== sources.length) throw new Error('project_ai_candidate_invalid');
  const sections = r.sections.map(raw => {
    const s = object(raw, ['heading', 'body', 'refs']);
    if (!Array.isArray(s.refs) || !s.refs.length || s.refs.length > 8 || s.refs.some(id => typeof id !== 'string' || !ids.has(id)) || new Set(s.refs).size !== s.refs.length) throw new Error('project_ai_candidate_invalid');
    return { heading: string(s.heading, 80), body: string(s.body, 1600), refs: s.refs as string[] };
  });
  const result = { projectId, stage, period: r.period as ReviewPeriod, kind: r.kind as ReviewKind, audience: r.audience as ProjectAudience, revision, title, sections, sources, readAt };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 24576) throw new Error('project_ai_candidate_too_large');
  return result;
}
export function reviewCandidateProblem(candidate: ReviewCandidate, scope: AssistantScope, draft: ReviewDraft): string {
  try { parseReviewCandidate(candidate); } catch { return '这份候选资料不完整，请重新生成。'; }
  if ((['projectId', 'stage', 'period', 'kind', 'audience'] as const).some(key => candidate[key] !== scope[key])) return '项目、用途或范围已变化，请按当前范围重新生成。';
  if (candidate.revision !== reviewDraftRevision(draft)) return '正文已修改或候选已采用，请基于当前成果重新生成。';
  return '';
}
export function reviewDraftText(draft: ReviewDraft, sources: AssistantSource[]): string {
  const included = new Set(draft.sections.flatMap(s => s.refs));
  return [draft.title, ...draft.sections.map(s => `${s.heading}\n${s.body}`), ...(included.size ? ['依据来源', ...sources.filter(s => included.has(s.id)).map((s, i) => `[${i + 1}] ${s.label} · ${s.id}`)] : [])].join('\n\n');
}
