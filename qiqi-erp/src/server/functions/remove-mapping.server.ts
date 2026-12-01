import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { mappingRuntime, type MappingKind } from '../mappings/runtime.js';

export default async function (input: { kind: MappingKind; setId: string; linkId: string; expectedRevision: number }) {
  await requireWorkspaceAdmin();
  const { kind, ...identity } = input;
  await mappingRuntime(kind).removeBinding(identity);
  return { ok: true };
}
