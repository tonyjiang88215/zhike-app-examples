import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { getMember, listMembers } from '../zhike-open-api.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { allPages } from '../mappings/pages.js';
import { allLoginPeople, eligiblePerson, personRuleValue,
  validateMemberMatchRules, workspaceMemberRuleValue, type MemberMatchRule } from '../mappings/member-rule.js';
import { mappingRuntime } from '../mappings/runtime.js';
import type { MappingTarget } from '../personnel/service.js';

/** 每条写入前独立复验；预览结果和客户端选择都不是授权或匹配事实。 */
export default async function (input: {
  target: MappingTarget; localId: string; externalId: string; rules: MemberMatchRule[];
}) {
  await requireWorkspaceAdmin();
  const rules = validateMemberMatchRules(input?.rules);
  const directory = runtimeDirectory();
  const context = await directory.getContext();
  if (!input?.target || context.environmentKey !== input.target.environmentKey
    || context.externalTenantId !== input.target.externalTenantId) throw new Error('mapping_connection_changed');

  const [member, person] = await Promise.all([getMember(input.localId), directory.getPerson(input.externalId)]);
  if (member.id !== input.localId || !person || person.id !== input.externalId
    || member.status !== 'active' || !eligiblePerson(person)) throw new Error('mapping_rule_changed');
  const candidateIds = new Set<string>();
  for (const rule of rules) {
    const localValue = workspaceMemberRuleValue(member, rule);
    if (!localValue) continue;
    const localQuery = rule === 'name' ? { name: member.displayName.trim() }
      : rule === 'mobile' ? { mobile: member.mobile ?? '' }
        : { primaryEmailAddress: member.primaryEmailAddress ?? '' };
    const localRawValue = rule === 'name' ? member.displayName.trim()
      : rule === 'mobile' ? member.mobile ?? '' : member.primaryEmailAddress ?? '';
    const selectedPersonRawValue = rule === 'name' ? person.name
      : rule === 'mobile' ? person.mobile ?? '' : person.email ?? '';
    // 手机号和邮箱允许格式归一化；所选人员命中时按企企原值复验，避免 +86 或大小写差异造成误拒绝。
    const externalValue = personRuleValue(person, rule) === localValue
      ? selectedPersonRawValue : localRawValue;
    const [localMatches, externalMatches] = await Promise.all([
      allPages(cursor => listMembers({ ...localQuery, status: 'active', limit: 100,
        ...(cursor === undefined ? {} : { cursor }) })),
      allLoginPeople(page => directory.listLoginPeopleByRule(rule, externalValue, page)),
    ]);
    const exactMembers = localMatches.filter(item => item.status === 'active'
      && workspaceMemberRuleValue(item, rule) === localValue);
    const exactPeople = externalMatches.filter(item => eligiblePerson(item)
      && personRuleValue(item, rule) === localValue);
    if (exactMembers.length === 1 && exactMembers[0]?.id === member.id && exactPeople.length === 1) {
      const matched = exactPeople[0];
      if (!matched) throw new Error('mapping_rule_changed');
      candidateIds.add(matched.id);
    }
  }
  if (candidateIds.size !== 1 || !candidateIds.has(person.id)) throw new Error('mapping_rule_changed');

  const service = mappingRuntime('member');
  return service.createBinding({ target: { environmentKey: context.environmentKey, externalTenantId: context.externalTenantId },
    localId: member.id, externalId: person.id });
}
