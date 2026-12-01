import { loadTarget, type Target } from '../crm.js';
import { searchMinutes } from '../feishu.js';
import { readPersonalFeishuConnection } from '../personal-connection.js';

export default async function listMinutes(input: Target & { query: string; page?: string }) {
  const { object, recordId, query, page } = input;
  if ((object !== 'accounts' && object !== 'opportunities') || typeof query !== 'string' || [...query].length > 50
    || (page !== undefined && (typeof page !== 'string' || page.length > 2048))) throw new Error('invalid_minute_search');
  await loadTarget({ object, recordId });
  const { connection, identity } = await readPersonalFeishuConnection();
  return searchMinutes(connection.accessToken, identity.openId, query.trim(), page);
}
