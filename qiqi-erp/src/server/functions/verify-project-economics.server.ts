import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import type { JsonValue } from '@77-zhike/app-sdk';
import { readProjectEconomics } from '../project-economics.js';

export default async function verifyProjectEconomics(input: Parameters<typeof readProjectEconomics>[0]) {
  await requireWorkspaceAdmin();
  return await readProjectEconomics(input) as JsonValue;
}
