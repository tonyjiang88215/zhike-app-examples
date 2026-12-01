import { feishuOpenIdPattern, lookupFeishuMembers } from './feishu.js';
import type { DirectoryMember } from './member-links.js';

const normalizeMobile = (value?: string | null) => {
  const cleaned = value?.trim().replace(/[\s()-]/gu, '').replace(/^00/, '+') ?? '';
  if (/^\+86\d{11}$/.test(cleaned)) return cleaned.slice(3);
  return /^(?:\d{11}|\+[1-9]\d{6,14})$/.test(cleaned) ? cleaned : '';
};

function indexValues(values: Iterable<string>) {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

type Link = { localId: string; externalId: string };
export type MatchRow = {
  memberId: string; name: string; openId?: string;
  status: 'ready' | 'bound' | 'conflict' | 'missing';
  reason: 'matched' | 'bound' | 'occupied' | 'duplicate' | 'different' | 'no_match';
};

export async function matchMembers(accessToken: string, members: DirectoryMember[], links: Link[]): Promise<MatchRow[]> {
  const candidates = members.map(member => ({ member, mobile: normalizeMobile(member.mobile) }));
  const mobiles = indexValues(candidates.map(row => row.mobile));
  const mobileKeys = [...mobiles.keys()];
  const mobileMatches = new Map<string, Set<string>>();
  for (let offset = 0; offset < mobileKeys.length; offset += 50) {
    const found = await lookupFeishuMembers(accessToken, mobileKeys.slice(offset, offset + 50), []);
    for (const person of found) {
      const status = person.status;
      if (!person.user_id || !feishuOpenIdPattern.test(person.user_id) || !status?.is_activated
        || status.is_frozen || status.is_resigned || status.is_exited || status.is_unjoin) continue;
      const mobile = normalizeMobile(person.mobile);
      if (mobiles.has(mobile)) mobileMatches.set(mobile, new Set([...(mobileMatches.get(mobile) ?? []), person.user_id]));
    }
  }
  const byLocal = new Map(links.map(link => [link.localId, link.externalId]));
  const occupied = new Set(links.map(link => link.externalId));
  const resolved = candidates.map(({ member, mobile }) => {
    const ids = mobileMatches.get(mobile) ?? new Set<string>();
    return { member, ids, openId: ids.size === 1 ? [...ids][0] : undefined,
      duplicate: (mobiles.get(mobile) ?? 0) > 1 };
  });
  const claimants = indexValues(resolved.flatMap(({ ids }) => [...ids]));
  return resolved.map(({ member, ids, openId, duplicate }) => {
    const row = { memberId: member.id, name: member.displayName };
    const existing = byLocal.get(member.id);
    if (existing) return { ...row, status: 'bound', reason: 'bound' };
    if (duplicate || (openId && (claimants.get(openId) ?? 0) > 1)) {
      return { ...row, status: 'conflict', reason: 'duplicate' };
    }
    if (ids.size > 1) return { ...row, status: 'conflict', reason: 'different' };
    if (!openId) return { ...row, status: 'missing', reason: 'no_match' };
    if (occupied.has(openId)) return { ...row, status: 'conflict', reason: 'occupied' };
    return { ...row, openId, status: 'ready', reason: 'matched' };
  });
}
