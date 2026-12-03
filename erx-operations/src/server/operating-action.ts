import { getCurrentUser, ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { inputObject } from './project-workbench/read.js';
import { financialId } from './customer-financial-data.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { analyzeOperating } from './operating-analyst.js';
import { actionFacts, actionCustomerScope } from './project-actions.js';
import { parseOperatingQuery } from '../shared/operating-analysis.js';
import { readActionOperatingMap } from './operating-action-map.js';

/** 纯 ERX 经营分析 Action：只读当前成员获权企企项目报表与合同资金，交付前重验客户可见性。 */
export async function operatingAnalysisAction(raw: unknown) {
  getCurrentUser();
  if (!ZHIKE_CURRENT_USER_TOKEN) throw new Error('operating_action_current_user_required');
  const r = inputObject(raw, ['customerId', 'projectId', 'view', 'groupBy', 'metric', 'direction', 'onlyLoss', 'independentOnly', 'offset', 'snapshot', 'show']);
  if (r.customerId !== undefined && r.projectId !== undefined) throw new Error('operating_analysis_scope_invalid');
  let customerId: string | undefined, verify: (() => Promise<void>) | undefined;
  if (r.customerId !== undefined) {
    customerId = financialId(r.customerId);
    const scope = (await actionCustomerScope(customerId))!;
    verify = scope.verify;
  }
  const { customerId: _customerId, show: _show, ...query } = r;
  const q = parseOperatingQuery({ ...query, view: r.view ?? 'overview', ...(customerId ? { accountId: customerId } : {}) });
  const state = await readOperatingEconomics();
  const scoped = customerId ? { ...state, items: state.items.filter(p => p.customerId === customerId && p.accountId === customerId) } : state;
  const commercial = ['overview', 'receivables'].includes(q.view) && !q.projectId;
  const approvedMap = commercial || customerId ? await readActionOperatingMap(customerId) : undefined;
  const reads = approvedMap ? { map: Promise.resolve(approvedMap.map) } : undefined;
  const { snapshot: requestedSnapshot, ...currentQuery } = q;
  const result = await analyzeOperating(currentQuery, scoped, reads);
  if (approvedMap && commercial) {
    const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(approvedMap.basis))))]
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
    result.snapshot = `${result.snapshot ?? 'no-project-snapshot'}:${fingerprint}`;
    result.notes.push(...approvedMap.notes);
  }
  if (requestedSnapshot && requestedSnapshot !== result.snapshot) throw new Error('operating_analysis_snapshot_changed');
  result.query = q;
  const output = actionFacts(result);
  await approvedMap?.verify();
  await verify?.();
  return output;
}
