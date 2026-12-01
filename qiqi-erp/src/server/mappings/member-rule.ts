import type { Person, DirectoryPage } from '../erp/directory.js';
import type { Link, WorkspaceMember } from '../zhike-open-api.js';
import { allDirectoryPages } from './directory-pages.js';

export type MemberRuleStatus = 'ready' | 'mapped' | 'review' | 'missing';
export type MemberMatchRule = 'name' | 'mobile' | 'email';
export type MemberRuleRow = {
  localId: string;
  localLabel: string;
  externalId: string | null;
  externalLabel: string;
  status: MemberRuleStatus;
  reason: string;
};

const normalizeName = (value: string) => value.trim();
export const MEMBER_MATCH_RULE_LABELS: Record<MemberMatchRule, string> = {
  name: '姓名', mobile: '手机号', email: '邮箱',
};
export function validateMemberMatchRules(input: unknown): MemberMatchRule[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 3
    || input.some(rule => !['name', 'mobile', 'email'].includes(String(rule)))
    || new Set(input).size !== input.length) throw new Error('mapping_invalid_rules');
  return input as MemberMatchRule[];
}
export function normalizeMemberRuleValue(rule: MemberMatchRule, value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  if (rule === 'name') return normalizeName(value);
  if (rule === 'email') return value.trim().toLowerCase();
  let normalized = value.trim().replace(/[\s()-]/gu, '');
  if (/^0086\d{11}$/u.test(normalized)) normalized = normalized.slice(4);
  if (/^\+86\d{11}$/u.test(normalized)) normalized = normalized.slice(3);
  return normalized;
}
export const workspaceMemberRuleValue = (member: WorkspaceMember, rule: MemberMatchRule) =>
  normalizeMemberRuleValue(rule, rule === 'name' ? member.displayName
    : rule === 'mobile' ? member.mobile : member.primaryEmailAddress);
export const personRuleValue = (person: Person, rule: MemberMatchRule) =>
  normalizeMemberRuleValue(rule, rule === 'name' ? person.name : rule === 'mobile' ? person.mobile : person.email);
const personLabel = (person: Person) => `${person.name}${person.code ? ` · ${person.code}` : ''}`;
/** 企企登录人员还可能处于离职状态；disabledTime 为空并不代表在职。 */
export const eligiblePerson = (person: Person) => person.disabledTime === null && person.statusId === 'UserStatus.incumbent';

/** 预览必须基于完整 ERP 登录人员目录，不能把分页失败当作没有匹配。 */
export async function allLoginPeople(load: (input: { offset: number; limit: number }) => Promise<DirectoryPage<Person>>): Promise<Person[]> {
  return allDirectoryPages(load);
}

export function memberRuleRows(members: readonly WorkspaceMember[], people: readonly Person[],
  links: readonly Link[], setId: string | null, selectedRules: readonly MemberMatchRule[] = ['name']): MemberRuleRow[] {
  const rules = validateMemberMatchRules(selectedRules);
  const localIds = new Set<string>();
  const activeLocal = new Map<MemberMatchRule, Map<string, WorkspaceMember[]>>(
    rules.map(rule => [rule, new Map()]),
  );
  for (const member of members) {
    if (localIds.has(member.id)) throw new Error('mapping_identity_mismatch');
    localIds.add(member.id);
    if (member.status === 'active') {
      for (const rule of rules) {
        const value = workspaceMemberRuleValue(member, rule);
        if (!value) continue;
        const index = activeLocal.get(rule)!;
        index.set(value, [...(index.get(value) ?? []), member]);
      }
    }
  }

  const peopleById = new Map<string, Person>();
  const activePeople = new Map<MemberMatchRule, Map<string, Person[]>>(
    rules.map(rule => [rule, new Map()]),
  );
  for (const person of people) {
    if (peopleById.has(person.id)) throw new Error('mapping_identity_mismatch');
    peopleById.set(person.id, person);
    if (eligiblePerson(person)) {
      for (const rule of rules) {
        const value = personRuleValue(person, rule);
        if (!value) continue;
        const index = activePeople.get(rule)!;
        index.set(value, [...(index.get(value) ?? []), person]);
      }
    }
  }

  const linkedLocal = new Map<string, Link>();
  const linkedExternal = new Set<string>();
  for (const link of links) {
    if (link.setId !== setId || linkedLocal.has(link.localId) || linkedExternal.has(link.externalId)) {
      throw new Error('mapping_identity_mismatch');
    }
    linkedLocal.set(link.localId, link);
    linkedExternal.add(link.externalId);
  }

  return members.map(member => {
    const existing = linkedLocal.get(member.id);
    if (existing) return {
      localId: member.id, localLabel: member.displayName, externalId: existing.externalId,
      externalLabel: peopleById.has(existing.externalId) ? personLabel(peopleById.get(existing.externalId)!) : existing.externalId,
      status: 'mapped' as const, reason: '已有关联，不会覆盖',
    };
    const base = { localId: member.id, localLabel: member.displayName, externalId: null, externalLabel: '—' };
    if (member.status !== 'active') return { ...base, status: 'review' as const, reason: '智客成员已停用' };
    const candidates: { person: Person; rule: MemberMatchRule }[] = [];
    const reviewReasons: string[] = [];
    const missingReasons: string[] = [];
    for (const rule of rules) {
      const label = MEMBER_MATCH_RULE_LABELS[rule];
      const value = workspaceMemberRuleValue(member, rule);
      if (!value) { missingReasons.push(`智客未维护${label}`); continue; }
      const localMatches = activeLocal.get(rule)?.get(value) ?? [];
      if (localMatches.length !== 1) { reviewReasons.push(`智客存在相同${label}的成员`); continue; }
      const matches = activePeople.get(rule)?.get(value) ?? [];
      if (!matches.length) { missingReasons.push(`企企无相同${label}的在职登录人员`); continue; }
      if (matches.length !== 1) { reviewReasons.push(`企企存在 ${matches.length} 位相同${label}的人员`); continue; }
      const person = matches[0];
      if (!person) throw new Error('mapping_identity_mismatch');
      candidates.push({ person, rule });
    }
    const candidateIds = new Set(candidates.map(candidate => candidate.person.id));
    if (candidateIds.size > 1) return { ...base, status: 'review' as const, reason: '不同规则匹配到不同企企人员' };
    const person = candidates[0]?.person;
    if (!person) {
      const reason = reviewReasons[0] ?? (rules.length === 1 ? missingReasons[0] : null)
        ?? '所选规则未找到唯一在职人员';
      return { ...base, status: reviewReasons.length ? 'review' as const : 'missing' as const, reason };
    }
    if (linkedExternal.has(person.id)) return { ...base, externalId: person.id, externalLabel: personLabel(person),
      status: 'review' as const, reason: '企企人员已关联其他智客成员' };
    const matched = candidates.filter(candidate => candidate.person.id === person.id)
      .map(candidate => MEMBER_MATCH_RULE_LABELS[candidate.rule]).join('、');
    return { ...base, externalId: person.id, externalLabel: personLabel(person),
      status: 'ready' as const, reason: `${matched}一致 · 双方唯一` };
  });
}

export function memberRuleSummary(rows: readonly MemberRuleRow[]) {
  return { ready: rows.filter(row => row.status === 'ready').length,
    mapped: rows.filter(row => row.status === 'mapped').length,
    review: rows.filter(row => row.status === 'review').length,
    missing: rows.filter(row => row.status === 'missing').length };
}
