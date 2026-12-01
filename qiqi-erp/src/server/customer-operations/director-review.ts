import { getSetting } from '@77-zhike/app-sdk/server';
import { getRecord } from '../zhike-open-api.js';
import { projectCustomer } from './model.js';
import { readCommercialOpportunity } from './commercial.js';
import { readDirectorRecords } from './director-records.js';
import { snapshotProjectScope, snapshotProjects } from './snapshot-read.js';
import { ERP_SOURCE_KEY, parseErpSource } from './erp-source.js';
import { readProjectSnapshots } from './project-source.js';
import { unavailableTruth } from './truth.js';
import { validateDirectorScope, type DirectorScope } from '../../shared/director-records.js';
import type { OperatingDossier } from './workbench.js';

async function projectFor(scope: DirectorScope) {
  const ref = scope.cooperation;
  if (ref?.kind !== 'project') return { status: 'not-configured' as const };
  if (ref.originKey) {
    const snapshot = await snapshotProjectScope(scope.recordId, ref.recordId);
    if (!snapshot || snapshot.active.sourceId !== ref.sourceId || snapshot.active.originKey !== ref.originKey) throw new Error('director_project_scope_mismatch');
    return snapshotProjects(snapshot.active, [snapshot.project]);
  }
  // 未迁入明细快照的既有ERP来源沿用原先客户编码与来源核验，不借用新来源。
  const config = parseErpSource((await getSetting(ERP_SOURCE_KEY)).value), code = config?.customerCodes[scope.recordId];
  if (!config?.projects || config.projects.sourceId !== ref.sourceId || !code) throw new Error('director_project_scope_mismatch');
  const projects = await readProjectSnapshots(config.projects, scope.recordId, code);
  const selected = projects.items.filter(p => p.recordId === ref.recordId);
  if (selected.length !== 1) throw new Error('director_project_scope_mismatch');
  return { status: 'ready' as const, ...projects, items: selected };
}

/** 核心经营判断只等待精确合作、完整管理历史与原生目标/责任，不预读背景资料。 */
export async function readDirectorReview(input: DirectorScope) {
  const started = Date.now(), scope = validateDirectorScope(input);
  const [account, opportunity, projects, history] = await Promise.all([
    getRecord('accounts', scope.recordId),
    scope.cooperation?.kind === 'opportunity' ? readCommercialOpportunity(scope.recordId, scope.cooperation.recordId) : Promise.resolve(null),
    projectFor(scope), readDirectorRecords({ recordId: scope.recordId }),
  ]);
  if (account.objectSlug !== 'accounts' || account.recordId !== scope.recordId) throw new Error('director_account_mismatch');
  const customer: OperatingDossier = { ...projectCustomer(account), summaryOnly: true, truth: unavailableTruth(), events: [], actions: [], context: null,
    opportunities: opportunity ? [opportunity] : [], opportunityStatus: opportunity ? 'ready' : 'unavailable', quoteStatus: 'unavailable',
    sourceStates: { task: 'unavailable', note: 'unavailable', activity: 'unavailable' }, pendingConditions: null };
  const core = { customer, projects, coreOnly: true as const, projectsRead: scope.cooperation?.kind === 'project' };
  if (new TextEncoder().encode(JSON.stringify(core)).byteLength > 190 * 1024) throw new Error('director_review_too_large');
  const result = { status: 'ready' as const, ...core, history };
  console.warn('customer_operations.review_core_timing', { durationMs: Date.now() - started, kind: scope.cooperation?.kind ?? 'customer', historyHasMore: history.nextCursor !== null });
  // 不重读核心资料；大依据快照继续通过既有管理历史分页读取。
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 190 * 1024) return { status: 'history-separate' as const, ...core };
  return result;
}
