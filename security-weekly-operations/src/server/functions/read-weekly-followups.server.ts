import { getCurrentUser, getSetting } from '@77-zhike/app-sdk/server';
import type { FollowupStore } from '../../shared/dashboard.js';
import { getDashboardAccess, requireDepartment } from '../dashboard/access.js';
import { loadFollowupsForDepartments, settingKey, viewFollowups } from '../dashboard/followups.js';

export type ReadWeeklyFollowupsInput = string | { departments: string[] };

export default async function readWeeklyFollowups(input: ReadWeeklyFollowupsInput): Promise<FollowupStore | Record<string, FollowupStore>> {
  getCurrentUser();
  const access = getDashboardAccess();
  if (typeof input === 'string') {
    requireDepartment(access, input);
    const setting = await getSetting(settingKey(input));
    return viewFollowups(setting.value, setting.revision);
  }
  return loadFollowupsForDepartments(input?.departments || [], getSetting, 4);
}
