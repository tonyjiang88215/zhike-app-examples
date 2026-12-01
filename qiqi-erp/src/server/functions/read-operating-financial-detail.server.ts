import { snapshotProjectScope, readSnapshotPage } from '../customer-operations/snapshot-read.js';
import { readSnapshotRows } from '../customer-operations/snapshot-store.js';
import { snapshotId } from '../customer-operations/snapshot-model.js';
export default async function (input: { recordId: string; projectId: string; sourceId: string; originKey: string; batchId: string; kind: 'contract' | 'settlement'; cursor?: string; contractId?: string }) {
  const required = ['recordId', 'projectId', 'sourceId', 'originKey', 'batchId', 'kind', ...(input?.kind === 'settlement' ? ['contractId'] : [])];
  if (!input || !['contract', 'settlement'].includes(input.kind) || required.some(key => !Object.hasOwn(input, key))
    || Object.keys(input).some(key => ![...required, 'cursor'].includes(key)) || input.cursor !== undefined && (typeof input.cursor !== 'string' || !input.cursor || input.cursor.length > 8192)) throw new Error('operating_financial_scope_invalid');
  for (const key of ['recordId', 'projectId', 'sourceId', 'originKey', 'batchId'] as const) snapshotId(input[key]);
  if (input.kind === 'settlement') snapshotId(input.contractId);
  const context = await snapshotProjectScope(input.recordId, input.projectId);
  if (!context || context.active.id !== input.batchId || context.active.originKey !== input.originKey || context.active.sourceId !== input.sourceId) throw new Error('operating_snapshot_context_changed');
  let total = Number(context.project.contract_count);
  if (input.kind === 'settlement') {
    const parent = await readSnapshotRows(context.query, context.active.sourceId, { ...context.scope, kind: 'contract', projectId: input.projectId, parentId: input.projectId, entityId: input.contractId });
    if (parent.length !== 1) throw new Error('operating_financial_scope_invalid');
    total = Number(parent[0]!.plan_count);
  }
  const page = await readSnapshotPage(context.query, context.active.sourceId, { ...context.scope, kind: input.kind, projectId: input.projectId, parentId: input.kind === 'settlement' ? input.contractId : input.projectId }, input.cursor);
  if (!Number.isSafeInteger(total) || total < 0 || page.items.length > total || !input.cursor && total > 0 && !page.items.length) throw new Error('operating_financial_count_invalid');
  return { items: page.items, total, nextCursor: page.nextCursor };
}
