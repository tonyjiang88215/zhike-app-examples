import { createCurrentUserErp } from './erp-api.js';
import { readCustomerBusinessCacheScope } from './business-view.js';
import { inputObject, reader } from './project-workbench/read.js';
import { locateActionProject, type ProjectTarget } from './project-action-locator.js';
import { analyzeProjectData } from './project-workbench/analysis.js';
import { readAssistantProject } from './project-workbench/assistant.js';

/** 纯 ERX 客户作用域核验：直接按企企 ERP Customer.id 复验当前成员可见性，不依赖 CRM Link。 */
export async function actionCustomerScope(customerId: unknown) {
  if (customerId === undefined) return undefined;
  if (typeof customerId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(customerId)) {
    throw new Error('project_action_subject_invalid');
  }
  const scope = await readCustomerBusinessCacheScope(customerId);
  await scope.verify();
  return {
    customerId: scope.customerId,
    verify: async () => {
      const current = await readCustomerBusinessCacheScope(customerId);
      if (current.customerId !== scope.customerId || JSON.stringify(current.identity) !== JSON.stringify(scope.identity)) {
        throw new Error('app_action_customer_scope_changed');
      }
      await current.verify();
    },
  };
}

async function locate(input: ProjectTarget & { customerId?: string }) {
  const scope = await actionCustomerScope(input.customerId), customerId = scope?.customerId, base = reader(await createCurrentUserErp());
  const read: ReturnType<typeof reader> = async (type, fields, criteria, variables) => {
    const scoped = type === 'Project' && fields.includes('customerId') && customerId;
    const rows = await base(
      type,
      fields,
      `${criteria}${scoped ? ' and customerId = :scopedCustomerId' : ''}`,
      { ...variables, ...(scoped ? { scopedCustomerId: customerId } : {}) },
    );
    if (scoped && rows.some(row => row.customerId !== customerId)) throw new Error('project_action_customer_mismatch');
    return rows;
  };
  return { target: await locateActionProject(input, read, customerId), read, verify: async () => { await scope?.verify(); } };
}

export function actionFacts<T>(value: T): T {
  const json = JSON.stringify(value, (_key, v) => (v === null ? undefined : v));
  if (new TextEncoder().encode(json).length > 60 * 1024) throw new Error('app_action_result_too_large');
  return JSON.parse(json);
}

export async function projectAnalysisAction(raw: unknown) {
  const r = inputObject(raw, ['customerId', 'projectId', 'query', 'view', 'stage', 'period', 'level', 'onlyOverPlan', 'ownerId', 'groupBy', 'offset', 'sourceIds', 'presentation', 'show']);
  const { target, read, verify } = await locate(r as ProjectTarget & { customerId?: string });
  if (target.status !== 'ready') {
    await verify();
    return target;
  }
  const { customerId: _customerId, query: _query, show: _show, ...options } = r;
  const { result } = await analyzeProjectData({ ...options, projectId: target.projectId, view: r.view ?? 'progress' }, read);
  result.presentation = 'evidence';
  result.notes[0] = `本次对话展示项目摘要，更多项目明细请在 App 项目工作台查看。${result.notes[0] ?? ''}`;
  const analysis = actionFacts(result);
  await verify();
  return { status: 'ready' as const, analysis };
}

export async function projectEvidenceAction(raw: unknown) {
  const r = inputObject(raw, ['customerId', 'projectId', 'query', 'section', 'stage', 'period', 'offset', 'sourceIds']);
  const { target, read, verify } = await locate(r as ProjectTarget & { customerId?: string });
  if (target.status !== 'ready') {
    await verify();
    return target;
  }
  const { customerId: _customerId, query: _query, ...options } = r;
  const evidence = actionFacts(await readAssistantProject({ ...options, projectId: target.projectId, stage: r.stage ?? 'all', period: r.period ?? '7d' }, 'internal', read));
  await verify();
  return { status: 'ready' as const, evidence };
}
