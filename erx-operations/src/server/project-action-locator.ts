import { financialId } from './customer-financial-data.js';
import type { reader } from './project-workbench/read.js';

export type ProjectTarget = { projectId?: string; query?: string };
const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
/** 复用完整分页 Reader；只在完整的当前人员/客户范围内判断唯一，不在页面首屏猜项目。 */
export async function locateActionProject(input: ProjectTarget, read: ReturnType<typeof reader>, customerId?: string) {
  if (input.projectId !== undefined && input.query !== undefined) throw new Error('project_action_target_invalid');
  const id = input.projectId === undefined ? undefined : financialId(input.projectId);
  const query = input.query?.trim();
  if (input.query !== undefined && (!query || query.length > 100 || /[\x00-\x1f\x7f]/.test(query))) throw new Error('project_action_target_invalid');
  if (!id && !query) return { status: 'needs-selection' as const, candidates: [] };
  const clauses = ['billStatus in :activeStatuses'];
  const variables: Record<string, unknown> = { activeStatuses: ACTIVE_STATUSES };
  if (customerId) {
    clauses.push('customerId = :scopedCustomerId');
    variables.scopedCustomerId = financialId(customerId);
  }
  if (id) {
    clauses.push('id = :projectId');
    variables.projectId = id;
  }
  const rows = await read('Project', ['id', 'code', 'name', 'customerId'], clauses.join(' and '), variables);
  const seen = new Set<string>();
  const projects = rows.map(row => {
    const projectId = financialId(row.id);
    if (seen.has(projectId) || typeof row.code !== 'string' || row.code.length > 300 || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 300 || id && projectId !== id) throw new Error('project_action_catalog_invalid');
    if (customerId && row.customerId !== customerId) throw new Error('project_action_customer_mismatch');
    seen.add(projectId); return { projectId, code: row.code, name: row.name };
  });
  if (id) return projects.length === 1 ? { status: 'ready' as const, projectId: id } : { status: 'not-found' as const, candidates: [] };
  const codes = projects.filter(p => p.code === query), names = projects.filter(p => p.name === query);
  const exact = codes.length ? codes : names;
  if (exact.length === 1) return { status: 'ready' as const, projectId: exact[0]!.projectId };
  const matches = exact.length ? exact : projects.filter(p => p.code.includes(query!) || p.name.includes(query!));
  return { status: matches.length ? 'needs-selection' as const : 'not-found' as const,
    totalCandidates: matches.length, hasMore: matches.length > 5,
    candidates: matches.slice(0, 5).map(p => ({ reference: p.projectId, code: p.code, name: p.name })) };
}
