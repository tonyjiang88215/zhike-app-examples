import type { ExternalImportSchema, ExternalRecordPage, ExternalRecordQuery, ExternalImportResult } from '../zhike-open-api.js';
import { SNAPSHOT_FIELDS, buildSnapshotRows, snapshotHash, snapshotId, verifySnapshotRow, verifySnapshotRows, type SnapshotRow, type BusinessDataset } from './snapshot-model.js';

export const SNAPSHOT_SETTING = 'customer-operations-snapshot-v1';
type Capture = { id: string; hash: string | null; count: number | null };
export type SnapshotBatch = { id: string; sourceId: string; originKey: string; publishedAt: string; captures: Record<string, Capture> };
type Refresh = { id: string; sourceId: string; originKey: string; memberId: string; connectionKey: string; configRevision: number; schemaRevision: number; schemaHash: string;
  accountIds: string[]; cursor: number; phase: 'collect' | 'verify'; status: 'running' | 'failed' | 'complete' | 'cancelled'; captures: Record<string, Capture>; lease: { token: string; expiresAt: number } | null; startedAt: string; error: string | null };
export type SnapshotState = { version: 1; sourceId: string | null; active: SnapshotBatch | null; previous: SnapshotBatch | null; refresh: Refresh | null };
export interface SnapshotPorts {
  memberId(): string; requireAdmin(): Promise<void>;
  setting(): Promise<{ value: unknown; revision: number }>; save(value: SnapshotState, revision: number): Promise<unknown>;
  schema(sourceId: string): Promise<ExternalImportSchema>; query(sourceId: string, input: ExternalRecordQuery): Promise<ExternalRecordPage>;
  publish(sourceId: string, input: { idempotencyKey: string; expectedSchemaRevision: number; rows: SnapshotRow[] }): Promise<ExternalImportResult>;
  scope(): Promise<{ accountIds: string[]; configRevision: number; connectionKey: string; originKey: string }>;
  connectionKey(): string; configRevision(): Promise<number>; account(recordId: string): Promise<unknown>;
  dataset(recordId: string): Promise<BusinessDataset>; now(): number; uuid(): string;
}
const empty = (): SnapshotState => ({ version: 1, sourceId: null, active: null, previous: null, refresh: null });
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('operating_snapshot_setting_invalid');
  return value as Record<string, unknown>;
}
function captures(value: unknown) {
  const result = record(value);
  if (!Object.keys(result).length || Object.keys(result).length > 100) throw new Error('operating_snapshot_setting_invalid');
  for (const [id, candidate] of Object.entries(result)) {
    snapshotId(id); const capture = record(candidate); snapshotId(capture.id);
    if (Object.keys(capture).sort().join() !== 'count,hash,id' || capture.hash !== null && (typeof capture.hash !== 'string' || !/^[a-f0-9]{64}$/.test(capture.hash))
      || capture.count !== null && (!Number.isSafeInteger(capture.count) || Number(capture.count) < 1 || Number(capture.count) > 20000)) throw new Error('operating_snapshot_setting_invalid');
  }
}
function batch(value: unknown) {
  const item = record(value);
  if (Object.keys(item).sort().join() !== 'captures,id,originKey,publishedAt,sourceId') throw new Error('operating_snapshot_setting_invalid');
  snapshotId(item.id); snapshotId(item.sourceId); snapshotId(item.originKey); captures(item.captures);
  if (typeof item.publishedAt !== 'string' || !Number.isFinite(Date.parse(item.publishedAt)) || Object.values(item.captures as Record<string, Capture>).some(c => !c.hash || c.count === null)) throw new Error('operating_snapshot_setting_invalid');
}
export function parseSnapshotState(value: unknown): SnapshotState {
  if (value === null) return empty();
  const state = record(value);
  if (state.version !== 1 || Object.keys(state).sort().join() !== 'active,previous,refresh,sourceId,version') throw new Error('operating_snapshot_setting_invalid');
  if (state.sourceId !== null) snapshotId(state.sourceId);
  if (state.active !== null) { batch(state.active); if (record(state.active).sourceId !== state.sourceId) throw new Error('operating_snapshot_setting_invalid'); }
  if (state.previous !== null) batch(state.previous);
  if (state.refresh !== null) {
    const job = record(state.refresh);
    if (Object.keys(job).sort().join() !== 'accountIds,captures,configRevision,connectionKey,cursor,error,id,lease,memberId,originKey,phase,schemaHash,schemaRevision,sourceId,startedAt,status') throw new Error('operating_snapshot_setting_invalid');
    for (const key of ['id', 'sourceId', 'originKey', 'memberId']) snapshotId(job[key]);
    if (!Array.isArray(job.accountIds) || !job.accountIds.length || job.accountIds.length > 100 || new Set(job.accountIds).size !== job.accountIds.length) throw new Error('operating_snapshot_setting_invalid');
    job.accountIds.forEach(snapshotId);
    if (typeof job.connectionKey !== 'string' || job.connectionKey.length > 300 || typeof job.schemaHash !== 'string' || !/^[a-f0-9]{64}$/.test(job.schemaHash)
      || !Number.isSafeInteger(job.configRevision) || Number(job.configRevision) < 0 || !Number.isSafeInteger(job.schemaRevision) || Number(job.schemaRevision) < 1
      || !Number.isSafeInteger(job.cursor) || Number(job.cursor) < 0 || Number(job.cursor) > job.accountIds.length || !['collect', 'verify'].includes(String(job.phase))
      || !['running', 'failed', 'complete', 'cancelled'].includes(String(job.status)) || typeof job.startedAt !== 'string' || !Number.isFinite(Date.parse(job.startedAt))
      || job.error !== null && (typeof job.error !== 'string' || !/^[a-z][a-z0-9_]{0,95}$/.test(job.error))) throw new Error('operating_snapshot_setting_invalid');
    const own = record(job.captures);
    if (Object.keys(own).length) captures(own);
    if (Object.keys(own).some(id => !(job.accountIds as string[]).includes(id))) throw new Error('operating_snapshot_setting_invalid');
    if (job.lease !== null) {
      const lease = record(job.lease); snapshotId(lease.token);
      if (Object.keys(lease).sort().join() !== 'expiresAt,token' || !Number.isSafeInteger(lease.expiresAt)) throw new Error('operating_snapshot_setting_invalid');
    }
  }
  return state as unknown as SnapshotState;
}
export function verifySnapshotSchema(schema: ExternalImportSchema, sourceId: string) {
  const fields = Object.keys(SNAPSHOT_FIELDS);
  if (schema.sourceId !== sourceId || !Number.isSafeInteger(schema.schemaRevision) || schema.schemaRevision < 1 || !Array.isArray(schema.fields)
    || schema.fields.length !== fields.length || new Set(schema.fields.map(field => field.fieldKey)).size !== fields.length
    || fields.some(key => schema.fields.find(field => field.fieldKey === key)?.dataType !== SNAPSHOT_FIELDS[key as keyof typeof SNAPSHOT_FIELDS])
    || schema.fields.find(field => field.fieldIdentity === schema.uniqueFieldIdentity)?.fieldKey !== 'snapshot_key'
    || schema.fields.some(field => field.currency != null || field.required && !['snapshot_key', 'batch_id', 'capture_id', 'kind', 'account_id', 'erp_customer_id', 'origin_key', 'entity_id', 'name', 'as_of', 'captured_at'].includes(field.fieldKey))) throw new Error('operating_snapshot_schema_invalid');
}
const safeError = (error: unknown) => error instanceof Error && /^[a-z][a-z0-9_]{0,95}$/.test(error.message) ? error.message : 'operating_snapshot_refresh_failed';

export class SnapshotStore {
  private readonly ports: SnapshotPorts;
  constructor(ports: SnapshotPorts) { this.ports = ports; }
  async state() { const setting = await this.ports.setting(); return { state: parseSnapshotState(setting.value), revision: setting.revision }; }
  async maintenance() {
    await this.ports.requireAdmin(); const { state, revision } = await this.state(), job = state.refresh;
    return { revision, sourceId: state.sourceId, publishedAt: state.active?.publishedAt ?? null, customerCount: state.active ? Object.keys(state.active.captures).length : 0,
      refresh: job ? { id: job.id, status: job.status, phase: job.phase, completed: job.cursor, total: job.accountIds.length, error: job.error, busy: !!job.lease && job.lease.expiresAt > this.ports.now(), startedAt: job.startedAt } : null };
  }
  async configure(sourceId: string, expectedRevision: number) {
    await this.ports.requireAdmin(); snapshotId(sourceId);
    const current = await this.state();
    if (current.revision !== expectedRevision || current.state.refresh?.status === 'running') throw new Error('operating_snapshot_revision_changed');
    verifySnapshotSchema(await this.ports.schema(sourceId), sourceId);
    if (current.state.sourceId !== sourceId) await this.ports.save({ ...empty(), sourceId, previous: current.state.active }, current.revision);
    return this.maintenance();
  }
  async begin() {
    await this.ports.requireAdmin(); const current = await this.state(), sourceId = current.state.sourceId;
    if (!sourceId) throw new Error('operating_snapshot_source_required');
    if (current.state.refresh && ['running', 'failed'].includes(current.state.refresh.status)) throw new Error('operating_snapshot_refresh_exists');
    const [schema, scope] = await Promise.all([this.ports.schema(sourceId), this.ports.scope()]); verifySnapshotSchema(schema, sourceId);
    if (!scope.accountIds.length || scope.accountIds.length > 100 || new Set(scope.accountIds).size !== scope.accountIds.length) throw new Error('operating_snapshot_scope_invalid');
    scope.accountIds.forEach(snapshotId); snapshotId(scope.originKey);
    const refresh: Refresh = { id: this.ports.uuid(), sourceId, originKey: scope.originKey, memberId: snapshotId(this.ports.memberId()), connectionKey: scope.connectionKey,
      configRevision: scope.configRevision, schemaRevision: schema.schemaRevision, schemaHash: await snapshotHash(schema), accountIds: scope.accountIds.sort(), cursor: 0, phase: 'collect', status: 'running', captures: {}, lease: null, startedAt: new Date(this.ports.now()).toISOString(), error: null };
    await this.ports.save({ ...current.state, refresh }, current.revision);
    return this.maintenance();
  }
  async rows(sourceId: string, input: SnapshotReadScope) { return readSnapshotRows(this.ports.query, sourceId, input); }
  async step(runId: string) {
    await this.ports.requireAdmin(); snapshotId(runId);
    const current = await this.state(), job = current.state.refresh;
    if (!job || job.id !== runId || !['running', 'failed'].includes(job.status) || job.memberId !== this.ports.memberId()) throw new Error('operating_snapshot_refresh_unavailable');
    if (job.lease && job.lease.expiresAt > this.ports.now()) throw new Error('operating_snapshot_refresh_busy');
    if (job.connectionKey !== this.ports.connectionKey() || job.configRevision !== await this.ports.configRevision() || current.state.sourceId !== job.sourceId) throw new Error('operating_snapshot_context_changed');
    const schema = await this.ports.schema(job.sourceId); verifySnapshotSchema(schema, job.sourceId);
    if (job.schemaRevision !== schema.schemaRevision || job.schemaHash !== await snapshotHash(schema)) throw new Error('operating_snapshot_schema_changed');
    const accountId = job.accountIds[job.cursor]; if (!accountId) throw new Error('operating_snapshot_progress_invalid');
    const token = this.ports.uuid();
    const locked: SnapshotState = { ...current.state, refresh: { ...job, status: 'running', error: null, lease: { token, expiresAt: this.ports.now() + 120000 } } };
    await this.ports.save(locked, current.revision);
    const initialCapture = job.captures[accountId];
    try {
      await this.ports.account(accountId);
      let capture = initialCapture, rows: SnapshotRow[] = [];
      if (capture) rows = await this.rows(job.sourceId, { batchId: job.id, accountId, captureId: capture.id, originKey: job.originKey });
      if (job.phase === 'collect') {
        if (!rows.some(row => row.kind === 'customer')) {
          // 新尝试写独立 capture，迟到旧写入无法覆盖将来启用的数据。
          capture = { id: token, hash: null, count: null };
          const checkpoint = await this.owned(runId, token);
          await this.ports.save({ ...checkpoint.state, refresh: { ...checkpoint.state.refresh!, captures: { ...checkpoint.state.refresh!.captures, [accountId]: capture } } }, checkpoint.revision);
          const data = await this.ports.dataset(accountId);
          if (data.recordId !== accountId) throw new Error('operating_snapshot_account_mismatch');
          rows = await buildSnapshotRows(data, { batchId: job.id, captureId: capture.id, originKey: job.originKey, capturedAt: new Date(this.ports.now()).toISOString() });
          // 客户 header 最后发布，存在 header 才意味着本客户已提交全体行。
          const ordered = [...rows.filter(row => row.kind !== 'customer'), ...rows.filter(row => row.kind === 'customer')];
          for (let start = 0; start < ordered.length; start += 500) {
            await this.owned(runId, token);
            const result = await this.ports.publish(job.sourceId, { idempotencyKey: `ops:${job.id}:${capture.id}:${start}`, expectedSchemaRevision: job.schemaRevision, rows: ordered.slice(start, start + 500) });
            if (result.sourceId !== job.sourceId || result.status !== 'published' || !Number.isSafeInteger(result.publishedDataRevision) || Number(result.publishedDataRevision) < 1 || result.problemRowCount !== 0 || result.unmatchedRowCount !== 0 || result.errorCode !== null) throw new Error('operating_snapshot_import_not_published');
          }
          rows = await this.rows(job.sourceId, { batchId: job.id, accountId, captureId: capture.id, originKey: job.originKey });
        }
      }
      if (!capture) throw new Error('operating_snapshot_capture_missing');
      const verified = await verifySnapshotRows(rows, { batchId: job.id, accountId, captureId: capture.id, originKey: job.originKey });
      const header = verified.find(row => row.kind === 'customer')!;
      if (job.phase === 'verify' && (capture.hash !== header.payload_hash || capture.count !== verified.length)) throw new Error('operating_snapshot_capture_changed');
      capture = { id: capture.id, hash: String(header.payload_hash), count: verified.length };
      const latest = await this.owned(runId, token), latestJob = latest.state.refresh!;
      const complete = job.phase === 'verify' && job.cursor + 1 === job.accountIds.length;
      const nextJob: Refresh = { ...latestJob, captures: { ...latestJob.captures, [accountId]: capture }, cursor: job.cursor + 1, lease: null };
      if (job.phase === 'collect' && nextJob.cursor === job.accountIds.length) { nextJob.phase = 'verify'; nextJob.cursor = 0; }
      if (complete) nextJob.status = 'complete';
      const active: SnapshotBatch | null = complete ? { id: job.id, sourceId: job.sourceId, originKey: job.originKey, captures: nextJob.captures, publishedAt: new Date(this.ports.now()).toISOString() } : latest.state.active;
      await this.ports.save({ ...latest.state, refresh: nextJob, active, previous: complete ? latest.state.active : latest.state.previous }, latest.revision);
      return this.maintenance();
    } catch (error) {
      try { const latest = await this.owned(runId, token); await this.ports.save({ ...latest.state, refresh: { ...latest.state.refresh!, status: 'failed', lease: null, error: safeError(error) } }, latest.revision); } catch { /* 并发撤销或失权不能覆盖新状态。 */ }
      throw error;
    }
  }
  private async owned(runId: string, token: string) {
    await this.ports.requireAdmin(); const current = await this.state(), job = current.state.refresh;
    if (!job || job.id !== runId || job.status !== 'running' || job.lease?.token !== token || job.memberId !== this.ports.memberId() || job.connectionKey !== this.ports.connectionKey()
      || job.configRevision !== await this.ports.configRevision() || current.state.sourceId !== job.sourceId) throw new Error('operating_snapshot_refresh_unavailable');
    return current;
  }
  async cancel(runId: string) {
    await this.ports.requireAdmin(); const current = await this.state(), job = current.state.refresh;
    if (!job || job.id !== snapshotId(runId) || !['running', 'failed'].includes(job.status)) throw new Error('operating_snapshot_refresh_unavailable');
    await this.ports.save({ ...current.state, refresh: { ...job, status: 'cancelled', lease: null } }, current.revision);
    return this.maintenance();
  }
}

export type SnapshotReadScope = { batchId: string; accountId: string; captureId: string; originKey: string;
  kind?: 'customer' | 'project' | 'contract' | 'settlement'; projectId?: string; parentId?: string; entityId?: string;
};
export async function readSnapshotPage(query: SnapshotPorts['query'], sourceId: string, input: SnapshotReadScope, cursor?: string) {
  const filters: NonNullable<ExternalRecordQuery['filters']> = [{ field: 'batch_id', operator: 'eq', value: input.batchId }, { field: 'account_id', operator: 'eq', value: input.accountId }, { field: 'capture_id', operator: 'eq', value: input.captureId }];
  for (const [field, value] of [['kind', input.kind], ['project_id', input.projectId], ['parent_id', input.parentId], ['entity_id', input.entityId]] as const) if (value !== undefined) filters.push({ field, operator: 'eq', value });
  const page = await query(sourceId, { fields: Object.keys(SNAPSHOT_FIELDS), filters, limit: input.kind === 'contract' || input.kind === 'settlement' ? 10 : 100, ...(cursor ? { cursor } : {}) });
  if (page.sourceId !== sourceId || !page.schemaHash || !Number.isSafeInteger(page.dataRevision) || page.dataRevision < 1 || !Array.isArray(page.items)
    || !Array.isArray(page.fields) || Object.entries(SNAPSHOT_FIELDS).some(([key, type]) => page.fields.find(field => field.fieldSlug === key)?.valueType !== type)
    || page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || page.nextCursor === cursor)) throw new Error('operating_snapshot_source_changed');
  const items: SnapshotRow[] = [];
  for (const value of page.items) {
    if (value.revision !== page.dataRevision) throw new Error('operating_snapshot_source_changed');
    const row = await verifySnapshotRow(value.values);
    if (row.batch_id !== input.batchId || row.account_id !== input.accountId || row.capture_id !== input.captureId || row.origin_key !== input.originKey
      || filters.some(filter => row[filter.field as keyof SnapshotRow] !== filter.value)) throw new Error('operating_snapshot_scope_invalid');
    items.push(row);
  }
  if (new Set(items.map(row => row.snapshot_key)).size !== items.length) throw new Error('operating_snapshot_row_conflict');
  return { sourceId, items, nextCursor: page.nextCursor, schemaHash: page.schemaHash, dataRevision: page.dataRevision };
}
export async function readSnapshotRows(query: SnapshotPorts['query'], sourceId: string, input: SnapshotReadScope) {
  const items: SnapshotRow[] = [], cursors = new Set<string>(); let cursor: string | undefined, revision: number | undefined, hash: string | undefined;
  do {
    const page = await readSnapshotPage(query, sourceId, input, cursor);
    if (page.sourceId !== sourceId || !page.schemaHash || !Number.isSafeInteger(page.dataRevision) || page.dataRevision < 1 || !Array.isArray(page.items)
      || revision !== undefined && (page.dataRevision !== revision || page.schemaHash !== hash)) throw new Error('operating_snapshot_source_changed');
    revision = page.dataRevision; hash = page.schemaHash;
    for (const value of page.items) {
      const row = value;
      if (row.batch_id !== input.batchId || row.account_id !== input.accountId || row.capture_id !== input.captureId || row.origin_key !== input.originKey) throw new Error('operating_snapshot_scope_invalid');
      items.push(row);
    }
    if (items.length > 20000 || page.nextCursor !== null && (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor))) throw new Error('operating_snapshot_capacity_exceeded');
    if (page.nextCursor) cursors.add(page.nextCursor);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
