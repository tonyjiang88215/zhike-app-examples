import { readOpportunityPreproject } from '../preproject.js';

export default async function (input: { object: string; recordId: string }) {
  if (input.object !== 'opportunities') throw new Error('preproject_object_unsupported');
  return readOpportunityPreproject(input.recordId);
}
