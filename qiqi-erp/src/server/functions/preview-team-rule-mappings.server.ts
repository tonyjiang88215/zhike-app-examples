import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { listTeams, listLinks } from '../zhike-open-api.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { allPages } from '../mappings/pages.js';
import { mappingRuntime } from '../mappings/runtime.js';
import { allDepartments, teamRuleRows, teamRuleSummary } from '../mappings/team-rule.js';

export default async function () {
  await requireWorkspaceAdmin();
  const directory = runtimeDirectory();
  const context = await directory.getContext();
  const service = mappingRuntime('team');
  const [teams, departments, set] = await Promise.all([
    allPages(cursor => listTeams({ limit: 100, ...(cursor === undefined ? {} : { cursor }) })),
    allDepartments(input => directory.listDepartments(input)),
    service.discover(context),
  ]);
  const links = set ? await allPages(cursor => listLinks(set.id, { limit: 100,
    ...(cursor === undefined ? {} : { cursor }) })) : [];
  const currentContext = await directory.getContext();
  if (currentContext.environmentKey !== context.environmentKey
    || currentContext.externalTenantId !== context.externalTenantId) throw new Error('mapping_connection_changed');
  const rows = teamRuleRows(teams, departments, links, set?.id ?? null);
  return { context, rows, summary: teamRuleSummary(rows) };
}
