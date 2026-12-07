import type { Followup, FollowupStore, SaveFollowupInput } from '../../shared/dashboard.js';
import { runWithConcurrency } from './erp-client.js';

export const settingKey = (department: string) => 'weekly-followups-v4:' + department;
export interface StoredFollowups { records: Followup[]; requests: string[] }
export function decodeFollowups(value: unknown): StoredFollowups {
  if (value === null) return { records: [], requests: [] };
  if (!value || typeof value !== 'object' || !('records' in value) || !Array.isArray(value.records) || !('requests' in value) || !Array.isArray(value.requests)) throw new Error('跟进记录格式异常，请联系管理员。');
  return value as StoredFollowups;
}

export function validateFollowup(input: SaveFollowupInput) {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !['department','project','title','owner','due','status','baseline','text','id','requestId','expectedRevision'].includes(k))) throw new Error('跟进参数无效。');
  for (const key of ['department','project','title','owner','due','text','requestId'] as const) {
    if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > (key === 'text' ? 2000 : 200)) throw new Error('请填写完整的项目、事项、负责人、复查日与本次记录。');
  }
  if (typeof input.baseline !== 'string' || input.baseline.length > 6000 || typeof input.id !== 'string' || input.id.length > 120) throw new Error('问题依据过长或记录编号无效。');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.due) || new Date(input.due+'T00:00:00Z').toISOString().slice(0,10)!==input.due) throw new Error('复查日期无效。');
  if (!['待推进','进行中','待复查','已完成'].includes(input.status) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision<0) throw new Error('状态或记录版本无效。');
}

export function appendFollowup(current: StoredFollowups, input: SaveFollowupInput, actor: string, now: string): StoredFollowups {
  validateFollowup(input);
  if (current.requests.includes(input.requestId)) return current;
  const records=structuredClone(current.records);
  const existing=records.find(r=>r.id===input.id);
  if (input.id && !existing) throw new Error('跟进记录已变更，请刷新后重试。');
  const action={date:now,text:input.text.trim(),actor,status:input.status};
  if (existing) {
    if(existing.department!==input.department || existing.project!==input.project) throw new Error('已有跟进的所属部门和项目不能变更。');
    if(existing.actions.length>=100) throw new Error('本事项记录已达上限，请新建后续事项。');
    Object.assign(existing,{title:input.title.trim(),owner:input.owner.trim(),due:input.due,status:input.status});
    existing.actions.push(action);
  } else {
    if(records.length>=200)throw new Error('本部门跟进事项已达 PoC 上限。');
    records.push({id:input.requestId,department:input.department,project:input.project.trim(),title:input.title.trim(),owner:input.owner.trim(),due:input.due,status:input.status,baseline:input.baseline,actions:[action]});
  }
  return {records,requests:[...current.requests,input.requestId].slice(-400)};
}

export function viewFollowups(value: unknown, revision: number): FollowupStore {
  return {revision,records:decodeFollowups(value).records};
}

/** 限流并发读取多个部门的跟进记录（单部门异常不影响其余部门）。 */
export async function loadFollowupsForDepartments(
  departments: string[],
  readSetting: (key: string) => Promise<{ value: unknown; revision: number }>,
  concurrency = 4,
): Promise<Record<string, FollowupStore>> {
  const uniqueDepts = [...new Set(departments.map(d => String(d || '').trim()).filter(Boolean))].slice(0, 40);
  if (uniqueDepts.length === 0) return {};
  const entries = await runWithConcurrency(
    uniqueDepts.map(dept => async () => {
      try {
        const setting = await readSetting(settingKey(dept));
        return [dept, viewFollowups(setting.value, setting.revision)] as const;
      } catch {
        return [dept, viewFollowups(null, 0)] as const;
      }
    }),
    concurrency,
  );
  return Object.fromEntries(entries);
}
