import { createCurrentUserErp } from './erp-api.js';
import { readCustomerBusinessCacheScope } from './business-view.js';
import { inputObject, reader } from './project-workbench/read.js';
import { locateActionProject, type ProjectTarget } from './project-action-locator.js';
import { analyzeProjectData } from './project-workbench/analysis.js';
import { readAssistantProject } from './project-workbench/assistant.js';

type Subject = { object: 'accounts'; recordId: string };
/** 只允许 Host 的客户引用，Link 是范围，不是凭名称推断的关系。 */
export async function actionCustomerScope(subject: unknown) {
  if (subject === undefined) return undefined;
  const value = inputObject(subject, ['object', 'recordId']);
  if (value.object !== 'accounts' || typeof value.recordId !== 'string') throw new Error('project_action_subject_invalid');
  const recordId = value.recordId, scope = await readCustomerBusinessCacheScope(recordId);
  await scope.verify();
  return { customerId: scope.customerId, verify: async () => {
    const current = await readCustomerBusinessCacheScope(recordId);
    if (current.customerId !== scope.customerId || JSON.stringify(current.identity) !== JSON.stringify(scope.identity)) throw new Error('app_action_customer_scope_changed');
    await current.verify();
  } };
}
async function locate(input: ProjectTarget & { subject?: Subject }) {
  const scope = await actionCustomerScope(input.subject), customerId = scope?.customerId, base = reader(await createCurrentUserErp());
  const read: ReturnType<typeof reader> = async (type, fields, criteria, variables = {}) => {
    const scoped = type === 'Project' && fields.includes('customerId') && customerId;
    const rows = await base(
      type,
      fields,
      scoped ? `${criteria} and customerId = :scopedCustomerId` : criteria,
      scoped ? { ...variables, scopedCustomerId: customerId } : variables,
    );
    if (scoped && rows.some(row => row.customerId !== customerId)) throw new Error('project_action_customer_mismatch');
    return rows;
  };
  return { target: await locateActionProject(input, read, customerId), read, verify: async () => { await scope?.verify(); } };
}
/** 未知值省略，不补0；Schema沿用既有工具的可选字段语义。 */
export function actionFacts<T>(value: T): T {
  const json = JSON.stringify(value, (_key, v) => v === null ? undefined : v);
  // 为 Host 64 KiB 结果上限保留 envelope 空间；超限不截掉范围/来源冒充完整。
  if (new TextEncoder().encode(json).length > 60 * 1024) throw new Error('app_action_result_too_large');
  return JSON.parse(json);
}
export async function projectAnalysisAction(raw: unknown) {
  const r = inputObject(raw, ['subject','projectId','query','view','stage','period','level','onlyOverPlan','ownerId','groupBy','offset','sourceIds','presentation','show']);
  const { target, read, verify } = await locate(r as ProjectTarget);
  if (target.status !== 'ready') { await verify(); return target; }
  const { subject: _subject, query: _query, show: _show, ...options } = r;
  const { result } = await analyzeProjectData({ ...options, projectId: target.projectId, view: r.view ?? 'progress' }, read);
  // 独立 Action 交付简练摘要，不能沿旧 Agent 文案声称完整表格/图表已经展示。
  result.presentation = 'evidence';
  result.notes[0] = `本次对话展示项目摘要，更多项目明细请在 App 项目页查看。${result.notes[0] ?? ''}`;
  const analysis = actionFacts(result);
  await verify(); return { status: 'ready' as const, analysis };
}
export async function projectEvidenceAction(raw: unknown) {
  const r = inputObject(raw, ['subject','projectId','query','section','stage','period','offset','sourceIds']);
  const { target, read, verify } = await locate(r as ProjectTarget);
  if (target.status !== 'ready') { await verify(); return target; }
  const { subject: _subject, query: _query, ...options } = r;
  const evidence = actionFacts(await readAssistantProject({ ...options, projectId: target.projectId, stage: r.stage ?? 'all', period: r.period ?? '7d' }, 'internal', read));
  await verify(); return { status: 'ready' as const, evidence };
}
