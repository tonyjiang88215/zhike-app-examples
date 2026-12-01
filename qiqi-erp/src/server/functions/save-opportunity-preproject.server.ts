import { saveOpportunityPreproject } from '../preproject.js';

export default async function (input: { object: string; recordId: string; name: string;
  planStartDate: string; planEndDate: string }) {
  if (input.object !== 'opportunities') throw new Error('preproject_object_unsupported');
  return saveOpportunityPreproject({ opportunityId: input.recordId, name: input.name,
    planStartDate: input.planStartDate, planEndDate: input.planEndDate });
}
