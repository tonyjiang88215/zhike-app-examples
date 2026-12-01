import { savePreprojectSettings, type PreprojectConfig } from '../erp/preproject-config.js';

export default async function (input: { config: PreprojectConfig; expectedRevision: number }) {
  return savePreprojectSettings(input);
}
