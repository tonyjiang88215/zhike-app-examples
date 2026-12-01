import { ZHIKE_API_TOKEN } from '@77-zhike/app-sdk/server';

type LinkSet = { id: string; externalTenantId: string };
type Link = { id: string; revision: number; localId: string; externalId: string };

async function request<T>(path: string, payload?: object, key?: string, revision?: number): Promise<T | null> {
  const response = await fetch(`https://api-clm.77hub.com/v1${path}`, {
    method: revision !== undefined ? 'PATCH' : payload ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${ZHIKE_API_TOKEN}`,
      ...(revision !== undefined ? { 'if-match': `"${revision}"` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (!payload && response.status === 404) return null;
  if (response.status === 409) throw new Error('feishu_member_link_conflict');
  if (!response.ok) throw new Error('feishu_member_link_unavailable');
  return response.json() as Promise<T>;
}

async function digest(input: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
}

async function memberSet(tenantKey: string, create = false) {
  const key = `feishu-members-${(await digest(tenantKey)).slice(0, 24)}`;
  const list = await request<{ items: LinkSet[] }>(`/link-sets?owner=owned&key=${key}`);
  const set = list?.items[0] ?? (create ? await request<LinkSet>('/link-sets', {
    key, name: '飞书成员', localType: { kind: 'member' }, externalSystemKey: 'feishu',
    environmentKey: 'default', externalTenantId: tenantKey, externalType: 'open_id',
  }, `feishu-set-${key}`) : null);
  if (set && set.externalTenantId !== tenantKey) throw new Error('feishu_member_link_unavailable');
  return set;
}

export async function findMemberLink(memberId: string, tenantKey: string) {
  const lookup = await memberLinkLookup(tenantKey);
  return lookup(memberId);
}

export async function memberLinkLookup(tenantKey: string) {
  const set = await memberSet(tenantKey);
  return async (memberId: string) => {
    const link = set && await request<Link>(`/link-sets/${encodeURIComponent(set.id)}/lookup?localId=${encodeURIComponent(memberId)}`);
    if (link && link.localId !== memberId) {
      throw new Error('feishu_member_link_unavailable');
    }
    return link?.externalId ?? null;
  };
}

type Page<T> = { items: T[]; nextCursor?: string | null };

async function listAll<T>(path: string, params = new URLSearchParams()) {
  const rows: T[] = [];
  const cursors = new Set<string>();
  params.set('limit', '100');
  for (;;) {
    const page = await request<Page<T>>(`${path}?${params}`);
    if (!page || !Array.isArray(page.items)) throw new Error('feishu_member_link_unavailable');
    rows.push(...page.items);
    if (!page.nextCursor) return rows;
    if (cursors.has(page.nextCursor)) throw new Error('feishu_member_link_unavailable');
    cursors.add(page.nextCursor);
    params.set('cursor', page.nextCursor);
  }
}

export type DirectoryMember = { id: string; displayName: string; mobile: string | null; primaryEmailAddress: string | null };
export function listWorkspaceMembers() {
  return listAll<DirectoryMember>('/members', new URLSearchParams({ status: 'active' }));
}

export async function listMemberLinks(tenantKey: string) {
  const set = await memberSet(tenantKey);
  return set ? listAll<Link>(`/link-sets/${encodeURIComponent(set.id)}/links`) : [];
}

export async function bindMember(memberId: string, identity: { tenantKey: string; openId: string }) {
  const set = await memberSet(identity.tenantKey, true);
  if (!set) throw new Error('feishu_member_link_unavailable');
  const path = `/link-sets/${encodeURIComponent(set.id)}`;
  const local = await request<Link>(`${path}/lookup?localId=${encodeURIComponent(memberId)}`);
  if (local?.externalId === identity.openId) return;
  if (local) throw new Error('feishu_member_link_conflict');
  const external = await request<Link>(`${path}/lookup?externalId=${encodeURIComponent(identity.openId)}`);
  if (external && external.localId !== memberId) throw new Error('feishu_member_link_conflict');
  if (external) return;
  await request<Link>(`${path}/links`, {
    localId: memberId, externalId: identity.openId,
  }, `feishu-member-${await digest(`${set.id}/${memberId}/${identity.openId}`)}`);
}

export async function saveMemberLink(memberId: string, tenantKey: string, openId: string, expectedOpenId: string | null) {
  const set = await memberSet(tenantKey, true);
  if (!set) throw new Error('feishu_member_link_unavailable');
  const path = `/link-sets/${encodeURIComponent(set.id)}`;
  const current = await request<Link>(`${path}/lookup?localId=${encodeURIComponent(memberId)}`);
  if ((current?.externalId ?? null) !== expectedOpenId) throw new Error('feishu_member_link_changed');
  if (current?.externalId === openId) return;
  if (!current) return bindMember(memberId, { tenantKey, openId });
  await request<Link>(`${path}/links/${encodeURIComponent(current.id)}`, { externalId: openId }, undefined, current.revision);
}
