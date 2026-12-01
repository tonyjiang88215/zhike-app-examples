import { getCurrentUser, ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { inputObject } from './project-workbench/read.js';
import { financialId } from './customer-financial-data.js';
import { readOperatingEconomics } from './operating-economics-cache.js';
import { analyzeOperating } from './operating-analyst.js';
import { actionFacts, actionCustomerScope } from './project-actions.js';
import { parseOperatingQuery } from '../shared/operating-analysis.js';
import { readActionOperatingMap } from './operating-action-map.js';
import { readOperatingSummary } from './customer-operations/workbench.js';

/** 缓存 Reader 在聚合前复验当前成员的 ERP 项目 ID/编码及 CRM Link；不启动共享刷新。 */
export async function operatingAnalysisAction(raw: unknown) {
  getCurrentUser();
  if (!ZHIKE_CURRENT_USER_TOKEN) throw new Error('operating_action_current_user_required');
  const r = inputObject(raw, ['subject','projectId','view','groupBy','metric','direction','onlyLoss','independentOnly','offset','snapshot','show']);
  if (r.subject !== undefined && r.projectId !== undefined) throw new Error('operating_analysis_scope_invalid');
  let accountId: string | undefined, customerId: string | undefined, verify: (() => Promise<void>) | undefined;
  if (r.subject !== undefined) {
    const subject = inputObject(r.subject, ['object','recordId']);
    if (subject.object !== 'accounts') throw new Error('operating_analysis_scope_invalid');
    accountId = financialId(subject.recordId);
    const scope = (await actionCustomerScope(subject))!;
    customerId = scope.customerId; verify = scope.verify;
  }
  const { subject: _subject, show: _show, ...query } = r;
  const q = parseOperatingQuery({ ...query, view: r.view ?? 'overview', ...(accountId ? { accountId } : {}) });
  const state = await readOperatingEconomics();
  // Link 必须与真实 Project.customerId 一致。先求交再进入指标汇总，不能靠页面过滤。
  const scoped = customerId ? { ...state, items: state.items.filter(p => p.customerId === customerId && p.accountId === accountId) } : state;
  const commercial = ['overview','receivables','pipeline'].includes(q.view) && !q.projectId;
  const funds = ['overview','receivables'].includes(q.view) && !q.projectId;
  const approvedMap = commercial || accountId ? await readActionOperatingMap(accountId, funds) : undefined;
  const reads = approvedMap ? { map: Promise.resolve(approvedMap.map), summary: commercial && q.view !== 'receivables' ? readOperatingSummary().catch(() => null) : Promise.resolve(null) } : undefined;
  const { snapshot: requestedSnapshot, ...currentQuery } = q;
  const result = await analyzeOperating(currentQuery, scoped, reads);
  if (approvedMap && commercial) {
    const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(approvedMap.basis))))].map(v => v.toString(16).padStart(2,'0')).join('').slice(0,16);
    result.snapshot = `${result.snapshot ?? 'no-project-snapshot'}:${fingerprint}`;
    result.notes.push(...approvedMap.notes);
    if (approvedMap.incomplete) for (const signal of result.signals) if (signal.kind.startsWith('collection')) { signal.label = `已读客户范围 · ${signal.label}`; signal.basis += ' 其他客户金额未知，此值不是全局合计。'; }
  }
  if (requestedSnapshot && requestedSnapshot !== result.snapshot) throw new Error('operating_analysis_snapshot_changed');
  result.query = q;
  for (const source of result.sources) if (source.id.startsWith('customer:')) source.text = '有当前客户的业务资料可供后续核对；本次未查证其与具体项目毛利的因果关系。';
  const output = actionFacts(result);
  await approvedMap?.verify(); await verify?.(); return output;
}
