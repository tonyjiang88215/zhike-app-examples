import { getWorkspaceConnection } from '@77-zhike/app-sdk/server';
import { getQiqiClientForWorkspace } from './erp-api.js';

export async function connectionContext(value = getWorkspaceConnection().value,
  client = getQiqiClientForWorkspace()) {
  console.warn('qiqi_identity_started');
  const identity = await client.readTenantIdentity(value);
  console.warn('qiqi_identity_completed');
  return identity;
}
