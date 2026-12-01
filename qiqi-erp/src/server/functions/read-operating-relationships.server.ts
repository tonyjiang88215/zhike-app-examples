import { readOperatingRelationships } from '../customer-operations/relationships.js';
export default async function (input: { recordId: string }) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'recordId')) throw new Error('operating_relationship_scope_invalid');
  return readOperatingRelationships(input.recordId);
}
