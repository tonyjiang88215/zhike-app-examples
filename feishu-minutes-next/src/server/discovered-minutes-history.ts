import { kv } from '@77-zhike/app-sdk/server';
import { isMinuteArchivedByMember } from './archive-minute.js';
import { hash } from './crm.js';

type HistoricalCandidate = {
  ref: string;
  item: { source: string; startedAt?: string; duration?: string };
};

function scopeRef(member: string, value: string) {
  return hash(JSON.stringify([member, value]));
}

export async function loadDiscoveredBatch(ref: string, member: string): Promise<HistoricalCandidate[]> {
  if (!/^[a-f0-9]{64}$/.test(ref)) throw new Error('feishu_discovery_batch_unavailable');
  const key = `feishu-discovery-batch:${ref}`;
  const [raw, final, decision] = await Promise.all([
    kv.get(key), kv.get(`${key}:final`), kv.get(`${key}:delivery-decision`),
  ]);
  if (!raw || !final || decision !== 'issued') throw new Error('feishu_discovery_batch_unavailable');
  // 旧触发器先写 issued 才输出通知，202 只代表入站受理。
  const batch = JSON.parse(raw) as { member: string; occurrenceKey: string };
  if (batch.member !== member || await scopeRef(member, batch.occurrenceKey) !== ref) {
    throw new Error('feishu_discovery_batch_unavailable');
  }
  return JSON.parse(final) as HistoricalCandidate[];
}

export async function isDiscoveryCandidateSynced(candidateRef: string, source: string, member: string, tenantKey: string) {
  if (await kv.get(`feishu-discovery-candidate:${candidateRef}:synced`)) return true;
  return isMinuteArchivedByMember(tenantKey, source, member);
}
