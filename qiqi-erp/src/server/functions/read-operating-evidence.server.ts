import { getRecord } from '../zhike-open-api.js';
import { readTruthEvidence } from '../customer-operations/truth.js';
export default async function(input: { recordId: string; evidenceRefs: string[] }) {
  if (!input || typeof input.recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)
    || !Array.isArray(input.evidenceRefs) || input.evidenceRefs.some(ref => typeof ref !== 'string' || !ref || ref.length > 2048)) throw new Error('operating_evidence_invalid');
  const record = await getRecord('accounts', input.recordId);
  if (record.objectSlug !== 'accounts' || record.recordId !== input.recordId) throw new Error('operating_evidence_customer_mismatch');
  return readTruthEvidence(input.recordId, input.evidenceRefs);
}
