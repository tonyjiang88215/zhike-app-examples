import { getCurrentUser } from '@77-zhike/app-sdk/server';
import { getDashboardAccess } from '../dashboard/access.js';
import { loadLiveWeeklySnapshot } from '../dashboard/erp-snapshot.js';
import { projectDashboard } from '../dashboard/projection.js';

export type ReadWeeklyDashboardInput = {
  /** 为 true 时跳过短期缓存，强制重新调用企企 ERP `/erx/api/v1/graphql` 取数。 */
  forceRefresh?: boolean;
  /** 所选自然周周一日期（YYYY-MM-DD），默认当前北京时间所在周。 */
  weekStart?: string;
};

export default async function readWeeklyDashboard(input?: ReadWeeklyDashboardInput) {
  const currentUser = getCurrentUser();
  const currentUserName = typeof currentUser?.displayName === 'string' ? currentUser.displayName.trim() : '';
  const started = Date.now();
  const weekStart = typeof input?.weekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.weekStart)
    ? input.weekStart
    : undefined;
  console.warn('weekly_dashboard_invoke_started', { forceRefresh: Boolean(input?.forceRefresh), weekStart: weekStart ?? 'current' });
  const live = await loadLiveWeeklySnapshot({ forceRefresh: Boolean(input?.forceRefresh), weekStart });
  const liveDepartments = live.departments.map(d => d.name).filter(Boolean);
  const access = getDashboardAccess(liveDepartments);
  const snapshotJson = JSON.stringify(projectDashboard(live, access));
  console.warn('weekly_dashboard_invoke_completed', {
    elapsedMs: Date.now() - started,
    bytes: new TextEncoder().encode(snapshotJson).length,
    weekStart: live.erpMeta?.selectedWeekStart ?? weekStart ?? 'current',
    departments: liveDepartments.length,
    loadedSources: live.erpMeta?.loadedSources ?? [],
    unavailableSources: live.erpMeta?.unavailableSources ?? [],
  });
  return { access, snapshotJson, currentUserName };
}
