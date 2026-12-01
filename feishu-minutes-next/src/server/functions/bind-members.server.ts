import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { bindMember, listMemberLinks, listWorkspaceMembers, saveMemberLink } from '../member-links.js';
import { matchMembers, type MatchRow } from '../member-matching.js';
import { directoryPage, type DirectoryCursor } from '../member-directory.js';
import { feishuOpenIdPattern, lookupFeishuMembers, readDirectoryUser, readDirectoryUsers } from '../feishu.js';
import { getFeishuWorkspace } from '../workspace-connection.js';

type Input = { action: 'preview' } | { action: 'bind'; rows: { memberId: string; openId: string }[] }
  | { action: 'names' }
  | { action: 'directory'; memberId: string; query: string; cursor?: DirectoryCursor }
  | { action: 'save'; memberId: string; openId: string; expectedOpenId: string | null };
type Candidate = { openId: string; name: string; department: string; occupied: boolean; suggested: boolean };
type Result = { kind: 'preview'; rows: MatchRow[] }
  | { kind: 'applied'; applied: string[]; unchanged: string[]; rejected: string[] }
  | { kind: 'names'; names: Record<string, string> }
  | { kind: 'directory'; items: Candidate[]; next: DirectoryCursor | null }
  | { kind: 'saved' };

export default async function bindMembers(input: Input): Promise<Result> {
  await requireWorkspaceAdmin();
  const workspace = await getFeishuWorkspace();
  if (!workspace) throw new Error('feishu_workspace_required');
  if (input.action === 'names') {
    const links = await listMemberLinks(workspace.tenantKey);
    const ids = links.map(link => link.externalId).filter(id => feishuOpenIdPattern.test(id));
    const people = await readDirectoryUsers(workspace.accessToken, ids);
    return { kind: 'names', names: Object.fromEntries(people.map(person => [person.openId, person.name])) };
  }
  const [members, links] = await Promise.all([listWorkspaceMembers(), listMemberLinks(workspace.tenantKey)]);
  if (input.action === 'save' || input.action === 'directory') {
    const member = members.find(row => row.id === input.memberId);
    if (!member) throw new Error('feishu_member_link_unavailable');
    if (input.action === 'save') {
      if (!feishuOpenIdPattern.test(input.openId)) throw new Error('feishu_member_link_unavailable');
      const person = await readDirectoryUser(workspace.accessToken, input.openId);
      if (!person || person.openId !== input.openId) throw new Error('feishu_member_link_unavailable');
      await saveMemberLink(member.id, workspace.tenantKey, person.openId, input.expectedOpenId);
      return { kind: 'saved' };
    }
    const query = input.query.trim().toLowerCase().slice(0, 120);
    const page = await directoryPage(workspace.accessToken, input.cursor);
    const suggestions = !input.cursor && member.mobile ? await lookupFeishuMembers(workspace.accessToken, [member.mobile], []).catch(() => []) : [];
    const phoneIds = new Set(suggestions.map(person => person.user_id).filter((id): id is string => !!id && feishuOpenIdPattern.test(id)));
    const people = new Map(page.items.map(person => [person.openId, person]));
    const extra = await readDirectoryUsers(workspace.accessToken, [...phoneIds].filter(id => !people.has(id))).catch(() => []);
    for (const person of extra) people.set(person.openId, { ...person, department: '' });
    const occupied = new Set(links.filter(link => link.localId !== member.id).map(link => link.externalId));
    const items = [...people.values()].filter(person => !query || [person.name, person.department, person.mobile, person.email]
      .some(value => value.toLowerCase().includes(query))).map(person => ({
      openId: person.openId, name: person.name, department: person.department, occupied: occupied.has(person.openId),
      suggested: phoneIds.size ? phoneIds.has(person.openId) : person.name === member.displayName,
    }));
    return { kind: 'directory', items, next: page.next };
  }
  const rows = await matchMembers(workspace.accessToken, members, links);
  if (input.action === 'preview') return { kind: 'preview', rows };
  const current = new Map(rows.map(row => [row.memberId, row]));
  const selected = new Map(input.rows.map(row => [row.memberId, row.openId]));
  const applied: string[] = [];
  const unchanged: string[] = [];
  const rejected: string[] = [];
  for (const [memberId, openId] of selected) {
    const row = current.get(memberId);
    if (row?.status === 'bound' && links.some(link => link.localId === memberId && link.externalId === openId)) {
      unchanged.push(memberId);
      continue;
    }
    if (row?.status !== 'ready' || row.openId !== openId) {
      rejected.push(memberId);
      continue;
    }
    try {
      await bindMember(memberId, { tenantKey: workspace.tenantKey, openId });
      applied.push(memberId);
    } catch {
      rejected.push(memberId);
    }
  }
  return { kind: 'applied', applied, unchanged, rejected };
}
