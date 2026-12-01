import { readPreprojectOptions, type PreprojectOptionKind } from '../erp/preproject-options.js';

export default async function (input: { kind: PreprojectOptionKind; query?: string; id?: string; billTypeId?: string }) {
  return readPreprojectOptions(input);
}
