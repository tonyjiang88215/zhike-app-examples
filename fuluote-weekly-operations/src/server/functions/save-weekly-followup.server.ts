import { getCurrentUser, getSetting, setSetting } from '@77-zhike/app-sdk/server';
import type { SaveFollowupInput } from '../../shared/dashboard.js';
import { getDashboardAccess, requireDepartment } from '../dashboard/access.js';
import { appendFollowup, decodeFollowups, settingKey, validateFollowup, viewFollowups } from '../dashboard/followups.js';

export default async function saveWeeklyFollowup(input: SaveFollowupInput) {
  validateFollowup(input);
  const actor=getCurrentUser();
  requireDepartment(getDashboardAccess(),input.department);
  const key=settingKey(input.department), setting=await getSetting(key), current=decodeFollowups(setting.value);
  if(current.requests.includes(input.requestId)) return viewFollowups(setting.value,setting.revision);
  if(setting.revision!==input.expectedRevision)throw new Error('记录已被更新，请刷新跟进列表后再保存；本次输入仍保留。');
  const next=appendFollowup(current,input,actor.workspaceMemberId,new Date().toISOString());
  if(new TextEncoder().encode(JSON.stringify(next)).length>62000)throw new Error('本部门跟进记录接近 PoC 存储上限，请先导出整理；本次输入未丢失。');
  const saved=await setSetting(key,JSON.parse(JSON.stringify(next)),{expectedRevision:setting.revision,idempotencyKey:input.requestId});
  return viewFollowups(saved.value,saved.revision);
}
