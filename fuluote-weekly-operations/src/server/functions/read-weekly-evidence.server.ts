import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getDashboardAccess } from '../dashboard/access.js';
import { buildWeeklyEvidence } from '../dashboard/analysis.js';
import { settingKey, viewFollowups } from '../dashboard/followups.js';
import type { EvidenceQuery } from '../../shared/analysis.js';

export default async function readWeeklyEvidence(query:EvidenceQuery) {
  getCurrentUser();
  const access=getDashboardAccess();
  // 先核对范围，再读取对应安装内的跟进记录。界面上下文不授予权限。
  const initial=buildWeeklyEvidence(query,access);
  if(query.section!=='followups')return initial;
  const departments=query.scope==='全公司'?access.departments:[query.scope];
  const values=await Promise.all(departments.map(async department=>{
    const value=await getSetting(settingKey(department));
    return viewFollowups(value.value,value.revision).records;
  }));
  return buildWeeklyEvidence(query,access,values.flat());
}
