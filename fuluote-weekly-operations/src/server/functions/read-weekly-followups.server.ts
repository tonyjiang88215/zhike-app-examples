import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import { getDashboardAccess, requireDepartment } from '../dashboard/access.js';
import { settingKey, viewFollowups } from '../dashboard/followups.js';

export default async function readWeeklyFollowups(department: string) {
  getCurrentUser();
  requireDepartment(getDashboardAccess(),department);
  const setting=await getSetting(settingKey(department));
  return viewFollowups(setting.value,setting.revision);
}
