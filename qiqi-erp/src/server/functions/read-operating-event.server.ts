import { getRecord } from '../zhike-open-api.js';
import { readEvent } from '../customer-operations/read.js';
export default async function(input: { accountId: string; kind: 'note' | 'activity'; recordId: string }) {
  if (!input || Object.keys(input).some(k => !['accountId', 'kind', 'recordId'].includes(k))
    || !['note', 'activity'].includes(input.kind) || typeof input.accountId !== 'string' || typeof input.recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(input.accountId) || !/^[A-Za-z0-9_-]{1,100}$/.test(input.recordId)) throw new Error('operating_event_scope_invalid');
  const account = await getRecord('accounts', input.accountId);
  if (account.objectSlug !== 'accounts' || account.recordId !== input.accountId) throw new Error('operating_account_identity_mismatch');
  return readEvent(input.kind, input.recordId, input.accountId);
}
