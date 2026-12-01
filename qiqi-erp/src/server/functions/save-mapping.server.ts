import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { mappingRuntime, type MappingKind } from '../mappings/runtime.js';
import type { MappingTarget } from '../personnel/service.js';

export default async function (input: {
  kind: MappingKind; target: MappingTarget; localId: string; externalId: string;
  stored?: { setId: string; linkId: string; expectedRevision: number };
}) {
  await requireWorkspaceAdmin();
  const service = mappingRuntime(input.kind);
  const pair = { localId: input.localId, externalId: input.externalId };
  return { ...await (input.stored
    ? service.updateBinding({ ...input.stored, ...pair })
    : service.createBinding({ target: input.target, ...pair })) };
}
