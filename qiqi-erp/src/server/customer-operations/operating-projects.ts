import { getSetting } from '@77-zhike/app-sdk/server';
import { ERP_SOURCE_KEY, parseErpSource } from './erp-source.js';
import { readProjectSnapshots } from './project-source.js';
import { readSnapshotCustomer, snapshotProjects } from './snapshot-read.js';
export async function readOperatingProjects(input: { recordId: string }) {
  if (!input || Object.keys(input).join() !== 'recordId' || typeof input.recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)) throw new Error('operating_project_scope_invalid');
  const snapshot = await readSnapshotCustomer(input.recordId);
  if (snapshot) return snapshotProjects(snapshot.active, snapshot.rows);
  const config = parseErpSource((await getSetting(ERP_SOURCE_KEY)).value);
  if (!config?.projects) return { status: 'not-configured' as const };
  const code = config.customerCodes[input.recordId];
  if (!code) throw new Error('operating_project_mapping_unavailable');
  return { status: 'ready' as const, ...await readProjectSnapshots(config.projects, input.recordId, code) };
}
