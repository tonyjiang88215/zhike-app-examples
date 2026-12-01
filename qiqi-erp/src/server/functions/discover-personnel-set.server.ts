import { runtimePersonnel } from '../personnel/runtime.js';

export default async function () {
  const set = await runtimePersonnel().discover();
  return set ? { id: set.id, name: set.name, environmentKey: set.environmentKey,
    externalTenantId: set.externalTenantId, revision: set.revision } : null;
}
