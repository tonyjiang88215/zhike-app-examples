import { operatingSnapshotStore } from '../customer-operations/snapshot-runtime.js';
export default async function () { return operatingSnapshotStore().maintenance(); }
