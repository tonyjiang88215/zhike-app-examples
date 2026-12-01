import type { DashboardAccess } from '../../shared/dashboard.js';
import type snapshot from './snapshot.json';

/** 列表被裁剪到部门；公司汇总仅对老板保留，由角色分支读取。 */
export function projectDashboard(source: typeof snapshot, access: DashboardAccess): typeof snapshot;
