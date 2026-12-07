import { getCurrentUser, getSetting, setSetting } from '@77-zhike/app-sdk/server';
import type { SaveFollowupInput } from '../../shared/dashboard.js';
import { getDashboardAccess, requireDepartment } from '../dashboard/access.js';
import { loadLiveWeeklySnapshot } from '../dashboard/erp-snapshot.js';
import { toShanghaiIsoDate } from '../dashboard/erp-schema.js';
import { appendFollowup, decodeFollowups, settingKey, validateFollowup, viewFollowups } from '../dashboard/followups.js';

export default async function saveWeeklyFollowup(input: SaveFollowupInput) {
  const actor = getCurrentUser();
  const normalizedInput: SaveFollowupInput = input && typeof input === 'object'
    ? {
      ...input,
      owner: typeof input.owner === 'string' && input.owner.trim()
        ? input.owner
        : (typeof actor?.displayName === 'string' ? actor.displayName.trim() : ''),
      due: typeof input.due === 'string' && input.due.trim()
        ? input.due
        : toShanghaiIsoDate(Date.now()),
    }
    : input;
  validateFollowup(normalizedInput);
  const baseAccess = getDashboardAccess();
  if (!baseAccess.departments.includes(normalizedInput.department)) {
    const live = await loadLiveWeeklySnapshot();
    const liveAccess = getDashboardAccess(live.departments.map(d => d.name).filter(Boolean));
    requireDepartment(liveAccess, normalizedInput.department);
  }
  const key=settingKey(normalizedInput.department), setting=await getSetting(key), current=decodeFollowups(setting.value);
  if(current.requests.includes(normalizedInput.requestId)) return viewFollowups(setting.value,setting.revision);
  if(setting.revision!==normalizedInput.expectedRevision)throw new Error('记录已被更新，请刷新跟进列表后再保存；本次输入仍保留。');
  const next=appendFollowup(current,normalizedInput,actor.workspaceMemberId,new Date().toISOString());
  if(new TextEncoder().encode(JSON.stringify(next)).length>62000)throw new Error('本部门跟进记录接近 PoC 存储上限，请先导出整理；本次输入未丢失。');
  const saved=await setSetting(key,JSON.parse(JSON.stringify(next)),{expectedRevision:setting.revision,idempotencyKey:normalizedInput.requestId});
  return viewFollowups(saved.value,saved.revision);
}
