import { getCurrentUser, getWorkspaceConnection, getSetting, kv } from '@77-zhike/app-sdk/server';
import { createWorkspaceMemberErp } from './erp-api.js';
import { queryQiqiErpList as queryErpList } from '@77-zhike/app-sdk/server';
import { financialId, financialRow } from './customer-financial-data.js';
import type { ProjectWorkbench, ProjectDirectory } from '../shared/project-workbench.js';

const ACTIVE_STATUSES = ['BillStatus.effective', 'BillStatus.closed'];

const TTL = 7 * 86400, CHUNK = 60 * 1024, MAX_PARTS = 32;
// 与已有设置中的清空操作共用代次，旧在途请求只能写回旧代次。
const EPOCH_SETTING = 'operating-project-economics-v1';
type Info = { capturedAt: string; expiresAt: string; hit: boolean; stored: boolean };
type Manifest = { version: 1; batch: string; digest: string; parts: number; capturedAt: string; expiresAt: string };
async function hash(value: string) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(n => n.toString(16).padStart(2, '0')).join(''); }
function complete(value: ProjectWorkbench, projectId: string) {
  return value?.project?.id === projectId && typeof value.readAt === 'string' && Number.isFinite(Date.parse(value.readAt))
    && [value.project.stages, value.tasks, value.reports, value.deliverables].every(s => s?.status === 'ready' && Array.isArray(s.data));
}
function safeCode(error: unknown) { return error instanceof Error && /^runtime_kv_[a-z_]+$/.test(error.message) ? error.message : 'project_execution_cache_unavailable'; }
async function read<T>(key: string, valid: (value: T) => boolean) {
  try {
    const raw = await kv.get(key); if (!raw) return null;
    const m = JSON.parse(raw) as Manifest;
    if (m.version !== 1 || !/^[a-f0-9-]{36}$/.test(m.batch) || !/^[a-f0-9]{64}$/.test(m.digest)
      || !Number.isSafeInteger(m.parts) || m.parts < 1 || m.parts > MAX_PARTS || Date.parse(m.capturedAt) > Date.now()
      || !Number.isFinite(Date.parse(m.expiresAt)) || Date.parse(m.expiresAt) <= Date.now()
      || Date.parse(m.expiresAt) - Date.parse(m.capturedAt) !== TTL * 1000) return null;
    const pieces = await Promise.all(Array.from({ length: m.parts }, (_, i) => kv.get(`${key}:${m.batch}:${i}`)));
    if (pieces.some(p => p === null)) return null;
    const json = pieces.join(''); if (await hash(json) !== m.digest) return null;
    const value = JSON.parse(json) as T;
    return valid(value) ? { value, manifest: m } : null;
  } catch (e) { console.warn('qiqi_project_execution_cache_read_failed', { code: safeCode(e) }); return null; }
}
async function write(key: string, value: unknown, capturedAt: string, expiresAt: string) {
  try {
    const json = JSON.stringify(value), bytes = new TextEncoder().encode(json), parts: string[] = [], decoder = new TextDecoder('utf-8', { fatal: true });
    for (let i = 0; i < bytes.length;) {
      let end = Math.min(i + CHUNK, bytes.length);
      while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
      parts.push(decoder.decode(bytes.subarray(i, end))); i = end;
      if (parts.length > MAX_PARTS) return false;
    }
    const ttlInSeconds = Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000); if (ttlInSeconds <= 0) return false;
    const m: Manifest = { version: 1, batch: crypto.randomUUID(), digest: await hash(json), parts: parts.length, capturedAt, expiresAt };
    await Promise.all(parts.map((part, i) => kv.set(`${key}:${m.batch}:${i}`, part, { ttlInSeconds })));
    await kv.set(key, JSON.stringify(m), { ttlInSeconds }); return true;
  } catch (e) { console.warn('qiqi_project_execution_cache_write_failed', { code: safeCode(e) }); return false; }
}
async function identity(suffix: unknown) {
  const member = getCurrentUser().workspaceMemberId, connection = getWorkspaceConnection();
  const actor = await createWorkspaceMemberErp(member), setting = await getSetting(EPOCH_SETTING);
  const epoch = (setting.value as { epoch?: string } | null)?.epoch ?? 'initial';
  const key = `project-execution-shared-v1:${await hash(JSON.stringify([connection.id, connection.generation, actor.externalTenantId, epoch, suffix]))}`;
  return { actor, key };
}
/** 缓存业务值，不缓存人员映射、身份和可读范围；命中时只查询轻量ID投影。 */
export async function readCachedProjectExecution(input: { projectId: string }, load: (request: Awaited<ReturnType<typeof createWorkspaceMemberErp>>['erp']) => Promise<ProjectWorkbench>): Promise<ProjectWorkbench & { cacheInfo: Info }> {
  const started = Date.now(), projectId = financialId(input.projectId);
  if (Object.keys(input).some(k => k !== 'projectId')) throw new Error('project_input_invalid');
  const { actor, key } = await identity(['project', projectId]);
  const request = actor.erp;
  const { list: rootList, total: rootTotal } = await queryErpList(request, {
    objectType: 'Project',
    fields: ['id', 'code', 'billStatus'],
    criteriaStr: 'id = :projectId and billStatus in :activeStatuses',
    variables: { projectId, activeStatuses: ACTIVE_STATUSES },
    firstResult: 0,
    maxResult: 2,
  });
  if (!Array.isArray(rootList) || rootList.length !== 1 || rootTotal !== 1) throw new Error('project_not_visible');
  const root = financialRow(rootList[0]);
  if (root.id !== projectId || !['BillStatus.effective', 'BillStatus.closed'].includes(String(root.billStatus))) throw new Error('project_not_visible');
  const cached = await read<ProjectWorkbench>(key, value => complete(value, projectId));
  if (cached && cached.value.project.code === root.code) {
    // 来源记录的权限独立核验；取ID而不重读正文、工时和人员分派。
    const groups = [
      ['Project', 'stages', cached.value.project.stages], ['Project', 'progress', cached.value.reports], ['Project', 'deliverables', cached.value.deliverables],
    ] as const;
    let allowed = true;
    await Promise.all(groups.map(async ([objectType, field, source]) => { if (source.status === 'ready') {
      const { list } = await queryErpList(request, {
        objectType,
        fields: ['id', { fieldName: field, fields: ['id'] }],
        criteriaStr: 'id = :projectId',
        variables: { projectId },
        firstResult: 0,
        maxResult: 2,
        includeTotal: false,
      });
      const rows = Array.isArray(list) && list.length === 1 ? financialRow(list[0]) : {};
      const ids = Array.isArray(rows[field]) ? rows[field].map(r => financialRow(r).id) : [];
      if (rows.id !== projectId || new Set(ids).size !== new Set(source.data.map(r => r.id)).size || source.data.some(r => !ids.includes(r.id))) allowed = false;
    } }));
    // 任务来自两个独立来源，需两侧都可读，且旧任务仍在当前范围。
    if (cached.value.tasks.status === 'ready') {
      const taskRows: Record<string, unknown>[] = [];
      await Promise.all(['ProjectSchedule', 'WorkTask'].map(async objectType => {
        let offset = 0, total = 0;
        do {
          const { list: rows, total: pageTotal } = await queryErpList(request, {
            objectType,
            fields: ['id', 'projectId', ...(objectType === 'ProjectSchedule' ? [{ fieldName: 'tasks', fields: ['id', 'parentId', 'elementTypeId', 'isLeaf'] }] : ['parentId', 'elementTypeId', 'isLeaf'])],
            criteriaStr: objectType === 'ProjectSchedule'
              ? 'projectId = :projectId and billStatus in :activeStatuses and isChangeBill = false'
              : 'projectId = :projectId and billStatus in :activeStatuses',
            variables: { projectId, activeStatuses: ACTIVE_STATUSES },
            firstResult: offset,
            maxResult: 100,
          });
          total = pageTotal;
          if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total > 1000 || rows.length > 100 || !rows.length && offset < total) throw new Error('project_page_invalid');
          for (const r of rows) { const row = financialRow(r); if (row.projectId !== projectId) throw new Error('project_scope_mismatch'); for (const item of objectType === 'ProjectSchedule' ? Array.isArray(row.tasks) ? row.tasks : [] : [row]) taskRows.push(financialRow(item)); }
          offset += rows.length;
        } while (offset < total);
      }));
      const parents = new Set(taskRows.map(r => r.parentId).filter(Boolean));
      const taskIds = new Set(taskRows.filter(r => !['Stage', 'ProjectStage'].includes(String(r.elementTypeId)) && r.isLeaf !== false && !parents.has(r.id)).map(r => financialId(r.id)));
      if (taskIds.size !== new Set(cached.value.tasks.data.map(t => t.id)).size || cached.value.tasks.data.some(t => !taskIds.has(t.id))) allowed = false;
    }
    if (allowed) {
      console.warn('qiqi_project_execution_cache_hit', { projectId, elapsedMs: Date.now() - started });
      return { ...cached.value, asOfDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }), cacheInfo: { capturedAt: cached.manifest.capturedAt, expiresAt: cached.manifest.expiresAt, hit: true, stored: true } };
    }
  }
  const capturedAt = new Date().toISOString(), expiresAt = new Date(Date.parse(capturedAt) + TTL * 1000).toISOString(), value = await load(request);
  if (value.project.id !== projectId) throw new Error('project_scope_mismatch');
  const stored = complete(value, projectId) ? await write(key, value, capturedAt, expiresAt) : false;
  console.warn('qiqi_project_execution_cache_miss', { projectId, stored, elapsedMs: Date.now() - started });
  return { ...value, cacheInfo: { capturedAt, expiresAt, hit: false, stored } };
}

/** 目录同样缓存完整阶段；当前页ID/阶段ID投影仍由ERP重新授权。 */
export async function readCachedProjectDirectory(input: { offset: number }, load: (request: Awaited<ReturnType<typeof createWorkspaceMemberErp>>['erp']) => Promise<ProjectDirectory>): Promise<ProjectDirectory> {
  const offset = input.offset ?? 0;
  if (Object.keys(input).some(k => k !== 'offset') || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new Error('project_offset_invalid');
  const { actor, key } = await identity(['directory', offset]);
  const { list: listRows, total } = await queryErpList(actor.erp, {
    objectType: 'Project',
    fields: ['id', 'code', 'billStatus', { fieldName: 'stages', fields: ['id'] }],
    criteriaStr: 'billStatus in :activeStatuses',
    variables: { activeStatuses: ACTIVE_STATUSES },
    firstResult: offset,
    maxResult: 30,
  });
  if (!Array.isArray(listRows) || listRows.length > 30 || !Number.isSafeInteger(total) || Number(total) < offset + listRows.length) throw new Error('project_page_invalid');
  const visible = listRows.map(financialRow);
  const cached = await read<ProjectDirectory>(key, value => value?.offset === offset && Array.isArray(value.items) && value.items.length <= 30 && value.items.every(p => p.stages?.status === 'ready' && Array.isArray(p.stages.data)));
  if (cached && cached.value.total === total && cached.value.items.length === visible.length && cached.value.items.every((p, i) => {
    const row = visible[i]!;
    return row.id === p.id && row.code === p.code && Array.isArray(row.stages) && row.stages.length === (p.stages.status === 'ready' ? p.stages.data.length : -1) && p.stages.status === 'ready' && p.stages.data.every(s => (row.stages as unknown[]).some(v => financialRow(v).id === s.id));
  })) {
    console.warn('qiqi_project_directory_cache_hit', { offset, projects: visible.length });
    return { ...cached.value, asOfDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) };
  }
  const capturedAt = new Date().toISOString(), expiresAt = new Date(Date.parse(capturedAt) + TTL * 1000).toISOString(), value = await load(actor.erp);
  if (value.items.every(p => p.stages.status === 'ready')) await write(key, value, capturedAt, expiresAt);
  return value;
}
