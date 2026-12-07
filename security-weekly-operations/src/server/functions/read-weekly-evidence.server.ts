import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getDashboardAccess } from '../dashboard/access.js';
import { buildWeeklyEvidence } from '../dashboard/analysis.js';
import { loadLiveWeeklySnapshot } from '../dashboard/erp-snapshot.js';
import { loadFollowupsForDepartments } from '../dashboard/followups.js';
import type { EvidenceQuery } from '../../shared/analysis.js';

export default async function readWeeklyEvidence(query:EvidenceQuery) {
  getCurrentUser();
  const live=await loadLiveWeeklySnapshot({ weekStart: query.weekStart });
  const access=getDashboardAccess(live.departments.map(d=>d.name).filter(Boolean));
  // 先核对范围，再读取对应安装内的跟进记录。界面上下文不授予权限。
  const initial=buildWeeklyEvidence(query,access,[],live);
  if(query.section!=='followups')return initial;
  const departments=query.scope==='全公司'?access.departments:[query.scope];
  const stores=await loadFollowupsForDepartments(departments,getSetting,4);
  return buildWeeklyEvidence(query,access,Object.values(stores).flatMap(s=>s.records),live);
}
