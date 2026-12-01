import { operatingSnapshotStore } from '../customer-operations/snapshot-runtime.js';
export default async function (input: { action: 'begin' | 'continue' | 'cancel'; runId?: string }) {
  if (!input || Object.keys(input).sort().join() !== (input.action === 'begin' ? 'action' : 'action,runId')) throw new Error('operating_snapshot_request_invalid');
  const store = operatingSnapshotStore();
  if (input.action === 'begin') return store.begin();
  if (input.action === 'continue' && input.runId) return store.step(input.runId);
  if (input.action === 'cancel' && input.runId) return store.cancel(input.runId);
  throw new Error('operating_snapshot_request_invalid');
}
