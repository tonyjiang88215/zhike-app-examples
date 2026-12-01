import { operatingSnapshotStore } from '../customer-operations/snapshot-runtime.js';
export default async function (input: { sourceId: string; expectedRevision: number }) {
  if (!input || Object.keys(input).sort().join() !== 'expectedRevision,sourceId' || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error('operating_snapshot_config_invalid');
  return operatingSnapshotStore().configure(input.sourceId, input.expectedRevision);
}
