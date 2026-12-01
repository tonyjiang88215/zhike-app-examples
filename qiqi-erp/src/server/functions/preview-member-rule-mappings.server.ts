import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { listMembers, listLinks } from '../zhike-open-api.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { allPages } from '../mappings/pages.js';
import { mappingRuntime } from '../mappings/runtime.js';
import { allLoginPeople, memberRuleRows, memberRuleSummary, validateMemberMatchRules,
  type MemberMatchRule } from '../mappings/member-rule.js';

export default async function (input: { rules: MemberMatchRule[] }) {
  await requireWorkspaceAdmin();
  const rules = validateMemberMatchRules(input?.rules);
  const directory = runtimeDirectory();
  const context = await directory.getContext();
  const service = mappingRuntime('member');
  const [members, people, set] = await Promise.all([
    allPages(cursor => listMembers({ limit: 100, ...(cursor === undefined ? {} : { cursor }) })),
    allLoginPeople(input => directory.listLoginPeople(input)),
    service.discover(context),
  ]);
  const links = set ? await allPages(cursor => listLinks(set.id, { limit: 100, ...(cursor === undefined ? {} : { cursor }) })) : [];
  const currentContext = await directory.getContext();
  if (currentContext.environmentKey !== context.environmentKey
    || currentContext.externalTenantId !== context.externalTenantId) throw new Error('mapping_connection_changed');
  const rows = memberRuleRows(members, people, links, set?.id ?? null, rules);
  return { context, rules, rows, summary: memberRuleSummary(rows) };
}
