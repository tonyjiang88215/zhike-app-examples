import { createCurrentUserErp } from '../erp-api.js';
import { queryQiqiErpList as queryErpList, type QiqiErpFieldSpec as ErpFieldSpec } from '@77-zhike/app-sdk/server';
import { financialAmount, financialId, financialRow } from '../customer-financial-data.js';
import { forwardDate } from '../customer-forward.js';
import type { Project, ProjectDirectory, ProjectSource, ProjectStage, ProjectTask, ProjectWorkbench } from '../../shared/project-workbench.js';

export type ProjectRequest = Awaited<ReturnType<typeof createCurrentUserErp>>;
const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];
const ref = (fieldName: string) => ({ fieldName, fields: ['id', 'name'] });
const stageFields = ['id', 'projectId', 'name', 'planStartDate', 'planEndDate', 'endDate', 'statusId', 'outcome', 'mustSubmitDeliverable', 'subDeliverablesCount', 'planHours', 'workingHoursEffective'];
const projectFields = ['id', 'code', 'name', 'billTypeId', 'billStatus', 'customerId', ref('customer'), 'ownerUserId', ref('ownerUser'), 'planStartDate', 'planEndDate', 'projectStageId', 'convRateD2h', 'stagesCount', { fieldName: 'stages', fields: stageFields }];
const taskFields = ['id', 'name', 'projectId', 'projectStageId', 'parentId', 'elementTypeId', 'isLeaf', 'statusId', 'scheduledStart', 'scheduledFinish', 'actualFinish', 'workingHoursEffective', 'assignmentsCount', { fieldName: 'assignments', fields: ['id', 'taskId', 'userId', ref('user'), 'scheduledDuration'] }];
export const ready = <T>(data: T): ProjectSource<T> => ({ status: 'ready', data });
export const missing = (code = 'project_source_unavailable'): ProjectSource<never> => ({ status: 'unavailable', code });
export function text(value: unknown, max = 16000): string { if (value == null) return ''; if (typeof value !== 'string' || value.length > max) throw new Error('project_text_invalid'); return value.trim(); }
const optionalId = (value: unknown) => value == null || value === '' ? null : financialId(value);
export const amount = (value: unknown) => value == null || value === '' ? null : financialAmount(value);
function count(value: unknown): number | null { if (value == null) return null; if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error('project_count_invalid'); return Number(value); }
function nonnegative(value: unknown) { const n = amount(value); if (n !== null && n < 0) throw new Error('project_hours_invalid'); return n; }
function nameRef(row: Record<string, unknown>, key: string, idKey: string) {
  const id = optionalId(row[idKey]); if (row[key] == null) return '';
  const value = financialRow(row[key]); if (id && financialId(value.id) !== id) throw new Error('project_reference_mismatch'); return text(value.name, 300);
}
export function inputObject(value: unknown, keys: string[]) { const r = financialRow(value); if (Object.keys(r).some(key => !keys.includes(key))) throw new Error('project_input_invalid'); return r; }
function execution(status: string, finish: string | null): boolean | null { return finish || status === 'TaskStatus.done' ? true : ['TaskStatus.doing', 'TaskStatus.started', 'TaskStatus.inProgress', 'TaskStatus.todo', 'TaskStatus.notStarted'].includes(status) ? false : null; }
function childRows(parent: Record<string, unknown>, field: string) {
  const rows = parent[field], expected = count(parent[`${field}Count`]);
  if (!Array.isArray(rows) || expected === null || expected !== rows.length || rows.length > 1000) {
    console.warn('qiqi_project_children_incomplete', { source: field, expected, returned: Array.isArray(rows) ? rows.length : null });
    throw new Error('project_children_incomplete');
  }
  const seen = new Set<string>();
  return rows.map(value => { const r = financialRow(value), id = financialId(r.id); if (seen.has(id)) throw new Error('project_duplicate'); seen.add(id); return r; });
}
export function owned(row: Record<string, unknown>, projectId: string) { if (row.projectId !== projectId) throw new Error('project_scope_mismatch'); }
export async function source<T>(read: () => Promise<T>): Promise<ProjectSource<T>> {
  try { return ready(await read()); } catch (error) {
    const code = error instanceof Error && /^[a-z_0-9]{1,100}$/.test(error.message) ? error.message : 'project_source_unavailable';
    console.warn('qiqi_project_source_unavailable', { code }); return missing(code);
  }
}
/** 一次执行共享页预算，避免来源组合突破 Runner 的出站上限。 */
export function reader(request: ProjectRequest) {
  let pages = 0;
  return async (objectType: string, fields: readonly ErpFieldSpec[], criteriaStr: string, variables?: Record<string, unknown>) => {
    const result: Record<string, unknown>[] = [], seen = new Set<string>(); let total: number | null = null;
    do {
      if (++pages > 30) throw new Error('project_request_budget_exceeded');
      const { list: rows, total: rawTotal } = await queryErpList(request, {
        objectType,
        fields,
        criteriaStr,
        variables,
        firstResult: result.length,
        maxResult: 100,
      });
      const expected = count(rawTotal);
      if (!Array.isArray(rows) || rows.length > 100 || expected === null || expected > 1000 || (total !== null && expected !== total)) throw new Error('project_page_invalid');
      total = expected;
      if (!rows.length && result.length < total) throw new Error('project_page_incomplete');
      for (const value of rows) { const row = financialRow(value), id = financialId(row.id); if (seen.has(id)) throw new Error('project_duplicate'); seen.add(id); result.push(row); }
      if (result.length > total) throw new Error('project_page_invalid');
    } while (result.length < total!);
    return result;
  };
}
export type ProjectRead = ReturnType<typeof reader>;
function parseStage(r: Record<string, unknown>, projectId: string): ProjectStage {
  owned(r, projectId); const finish = forwardDate(r.endDate), status = text(r.statusId, 100);
  if (r.mustSubmitDeliverable != null && typeof r.mustSubmitDeliverable !== 'boolean') throw new Error('project_boolean_invalid');
  return { id: financialId(r.id), name: text(r.name, 300) || '未命名阶段', plannedStart: forwardDate(r.planStartDate), plannedFinish: forwardDate(r.planEndDate), actualFinish: finish, status, done: execution(status, finish), outcome: text(r.outcome), requiresDeliverable: typeof r.mustSubmitDeliverable === 'boolean' ? r.mustSubmitDeliverable : null, submittedCount: count(r.subDeliverablesCount), plannedHours: nonnegative(r.planHours), effectiveHours: nonnegative(r.workingHoursEffective) };
}
async function projectFrom(row: Record<string, unknown>): Promise<Project> {
  if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(row.billStatus))) throw new Error('project_status_invalid');
  const id = financialId(row.id), currentStageId = optionalId(row.projectStageId);
  const stages = await source(async () => { const items = childRows(row, 'stages').map(r => parseStage(r, id)); if (currentStageId && !items.some(s => s.id === currentStageId)) throw new Error('project_current_stage_missing'); return items; });
  return { id, code: text(row.code, 160), name: text(row.name, 300) || text(row.code, 160) || id, billTypeId: optionalId(row.billTypeId), customer: nameRef(row, 'customer', 'customerId'), owner: nameRef(row, 'ownerUser', 'ownerUserId'), plannedStart: forwardDate(row.planStartDate), plannedFinish: forwardDate(row.planEndDate), currentStageId, hoursPerDay: nonnegative(row.convRateD2h), stages };
}
export async function readProjectDirectory(input: unknown = {}, sharedRequest?: ProjectRequest): Promise<ProjectDirectory> {
  const r = inputObject(input, ['offset']), offset = r.offset ?? 0;
  if (!Number.isSafeInteger(offset) || Number(offset) < 0 || Number(offset) > 100000) throw new Error('project_offset_invalid');
  const request = sharedRequest ?? await createCurrentUserErp();
  const { list: rows, total: rawTotal } = await queryErpList(request, {
    objectType: 'Project',
    fields: projectFields,
    criteriaStr: 'billStatus in :activeStatuses',
    variables: { activeStatuses: ACTIVE_STATUSES },
    firstResult: Number(offset),
    maxResult: 30,
  });
  const total = count(rawTotal);
  if (!Array.isArray(rows) || rows.length > 30 || total === null || Number(offset) + rows.length > total || (!rows.length && Number(offset) < total)) throw new Error('project_page_invalid');
  const items = await Promise.all(rows.map(row => projectFrom(financialRow(row))));
  if (new Set(items.map(p => p.id)).size !== items.length) throw new Error('project_duplicate');
  const readAt = new Date().toISOString();
  return { items, total, offset: Number(offset), hasMore: Number(offset) + items.length < total, readAt, asOfDate: forwardDate(readAt)! };
}
export async function rootProject(read: ProjectRead, projectId: string) {
  const rows = await read('Project', projectFields, 'id = :projectId and billStatus in :activeStatuses', { projectId, activeStatuses: ACTIVE_STATUSES });
  if (rows.length !== 1 || rows[0]!.id !== projectId) throw new Error('project_not_visible'); return projectFrom(rows[0]!);
}
async function projected(read: ProjectRead, projectId: string, field: string, fields: readonly ErpFieldSpec[]) {
  const rows = await read('Project', ['id', `${field}Count`, { fieldName: field, fields }], 'id = :projectId and billStatus in :activeStatuses', { projectId, activeStatuses: ACTIVE_STATUSES });
  if (rows.length !== 1 || rows[0]!.id !== projectId) throw new Error('project_not_visible');
  const parent = rows[0]!, nested = parent[field], expected = count(parent[`${field}Count`]);
  const view = ({ progress: 'ProjectProgressView', deliverables: 'ProjectDeliverableView' } as Record<string, string>)[field];
  // ERP派生视图的列表计数可能为0而列表含记录；必须用独立分页结果核验，不能放宽子表校验。
  if (view && expected !== null && Array.isArray(nested) && nested.length !== expected) {
    console.warn('qiqi_project_view_count_mismatch', { source: field, expected, returned: nested.length });
    const projectedIds = new Set<string>();
    for (const value of nested) { const row = financialRow(value); owned(row, projectId); const id = financialId(row.id); if (projectedIds.has(id)) throw new Error('project_duplicate'); projectedIds.add(id); }
    const complete = await read(view, fields, 'projectId = :projectId', { projectId });
    for (const row of complete) owned(row, projectId);
    if (complete.length < expected || [...projectedIds].some(id => !complete.some(row => row.id === id))) throw new Error('project_children_incomplete');
    console.warn('qiqi_project_view_verified', { source: field, rows: complete.length });
    return complete;
  }
  return childRows(parent, field).map(r => { owned(r, projectId); return r; });
}
function tasksFrom(schedules: Record<string, unknown>[], work: Record<string, unknown>[], p: Project): ProjectTask[] {
  const all: Record<string, unknown>[] = [];
  for (const s of schedules) { owned(s, p.id); if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(s.billStatus))) throw new Error('project_status_invalid'); all.push(...childRows(s, 'tasks')); }
  all.push(...work);
  const parents = new Set(all.map(t => optionalId(t.parentId)).filter(Boolean)), result = new Map<string, ProjectTask>();
  const stageIds = new Set(p.stages.status === 'ready' ? p.stages.data.map(s => s.id) : []);
  for (const r of all) {
    owned(r, p.id); const id = financialId(r.id), stageId = optionalId(r.projectStageId);
    if (stageId && p.stages.status === 'ready' && !stageIds.has(stageId)) throw new Error('project_stage_mismatch');
    if (['Stage', 'ProjectStage'].includes(String(r.elementTypeId)) || r.isLeaf === false || parents.has(id)) continue;
    const status = text(r.statusId, 100), finish = forwardDate(r.actualFinish), owners: string[] = [], assignees: ProjectTask['assignees'] = [];
    let plannedHours: number | null = null;
    const assignments = r.assignments;
    if (Array.isArray(assignments)) {
      const seen = new Set<string>(); let sum = 0, complete = count(r.assignmentsCount) === assignments.length && assignments.length > 0 && p.hoursPerDay !== null && p.hoursPerDay > 0;
      for (const raw of assignments) { const a = financialRow(raw), aid = financialId(a.id); if (seen.has(aid) || (a.taskId != null && a.taskId !== id)) throw new Error('project_assignment_mismatch'); seen.add(aid);
        const owner = nameRef(a, 'user', 'userId'); if (owner && !owners.includes(owner)) owners.push(owner);
        const userId = optionalId(a.userId); if (userId && !assignees.some(p => p.id === userId)) assignees.push({ id: userId, name: owner || userId });
        const days = nonnegative(a.scheduledDuration); if (days === null) complete = false; else sum += days * (p.hoursPerDay ?? 0);
      }
      if (complete) plannedHours = financialAmount(sum);
    }
    const value: ProjectTask = { id, name: text(r.name, 300) || id, stageId, owners, assignees, plannedStart: forwardDate(r.scheduledStart), plannedFinish: forwardDate(r.scheduledFinish), actualFinish: finish, status, done: execution(status, finish), plannedHours, effectiveHours: nonnegative(r.workingHoursEffective) };
    if (result.has(id) && JSON.stringify(result.get(id)) !== JSON.stringify(value)) throw new Error('project_task_conflict'); result.set(id, value);
  }
  return [...result.values()];
}
export async function readProjectWorkbench(input: unknown, sharedRead?: ProjectRead): Promise<ProjectWorkbench> {
  const r = inputObject(input, ['projectId']), projectId = financialId(r.projectId);
  const read = sharedRead ?? reader(await createCurrentUserErp()), project = await rootProject(read, projectId);
  const verifyStage = (r: Record<string, unknown>) => { const id = optionalId(r.projectStageId); if (id && project.stages.status === 'ready' && !project.stages.data.some(s => s.id === id)) throw new Error('project_stage_mismatch'); return id; };
  const [reports, deliverables, schedules] = await Promise.all([
    source(async () => (await projected(read, projectId, 'progress', ['id', 'projectId', 'projectStageId', 'code', 'businessDate', 'description', 'progressDescription', 'reportUserId', ref('reportUser')])).map(r => ({ id: financialId(r.id), stageId: verifyStage(r), code: text(r.code, 160), date: forwardDate(r.businessDate), author: nameRef(r, 'reportUser', 'reportUserId'), text: [text(r.description), text(r.progressDescription)].filter(Boolean).join('\n') }))),
    source(async () => (await projected(read, projectId, 'deliverables', ['id', 'projectId', 'projectStageId', 'name', 'description', 'submitTime', 'submitUserId', ref('submitUser'), 'attachmentsCount'])).map(r => ({ id: financialId(r.id), stageId: verifyStage(r), name: text(r.name, 300) || '未命名成果', text: text(r.description), submittedAt: forwardDate(r.submitTime), author: nameRef(r, 'submitUser', 'submitUserId'), attachments: count(r.attachmentsCount) }))),
    source(() => read('ProjectSchedule', ['id', 'projectId', 'billStatus', 'tasksCount', { fieldName: 'tasks', fields: taskFields }], 'projectId = :projectId and billStatus in :activeStatuses and isChangeBill = false', { projectId, activeStatuses: ACTIVE_STATUSES })),
  ]);
  const work = await source(() => read('WorkTask', [...taskFields, 'billStatus'], 'projectId = :projectId and billStatus in :activeStatuses', { projectId, activeStatuses: ACTIVE_STATUSES }));
  const tasks = schedules.status === 'ready' && work.status === 'ready' ? await source(async () => { for (const t of work.data) if (!['BillStatus.effective', 'BillStatus.closed'].includes(String(t.billStatus))) throw new Error('project_status_invalid'); return tasksFrom(schedules.data, work.data, project); }) : missing('project_tasks_incomplete');
  const readAt = new Date().toISOString(); return { project, tasks, reports, deliverables, readAt, asOfDate: forwardDate(readAt)! };
}
