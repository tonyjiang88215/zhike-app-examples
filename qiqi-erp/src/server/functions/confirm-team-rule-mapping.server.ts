import { requireWorkspaceAdmin } from '@77-zhike/app-sdk/server';
import { getTeam, listTeams } from '../zhike-open-api.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { allPages } from '../mappings/pages.js';
import { allDepartments, eligibleDepartment, normalizeTeamName } from '../mappings/team-rule.js';
import { mappingRuntime } from '../mappings/runtime.js';
import type { MappingTarget } from '../personnel/service.js';

/** 预览只提供建议；每条写入前按当前连接和完整同名候选重新复验。 */
export default async function (input: { target: MappingTarget; localId: string; externalId: string }) {
  await requireWorkspaceAdmin();
  const directory = runtimeDirectory();
  const context = await directory.getContext();
  if (!input?.target || context.environmentKey !== input.target.environmentKey
    || context.externalTenantId !== input.target.externalTenantId) throw new Error('mapping_connection_changed');

  const [team, department] = await Promise.all([getTeam(input.localId), directory.getDepartment(input.externalId)]);
  const name = normalizeTeamName(team.name);
  if (team.id !== input.localId || team.status !== 'active' || !name || !department
    || department.id !== input.externalId || !eligibleDepartment(department)
    || normalizeTeamName(department.name) !== name) throw new Error('mapping_rule_changed');

  const [teams, departments] = await Promise.all([
    allPages(cursor => listTeams({ name, status: 'active', limit: 100,
      ...(cursor === undefined ? {} : { cursor }) })),
    allDepartments(page => directory.listDepartmentsByName(name, page)),
  ]);
  const exactTeams = teams.filter(item => item.status === 'active' && normalizeTeamName(item.name) === name);
  const exactDepartments = departments.filter(item => eligibleDepartment(item) && normalizeTeamName(item.name) === name);
  if (exactTeams.length !== 1 || exactTeams[0]?.id !== team.id
    || exactDepartments.length !== 1 || exactDepartments[0]?.id !== department.id) throw new Error('mapping_rule_changed');

  return mappingRuntime('team').createBinding({
    target: { environmentKey: context.environmentKey, externalTenantId: context.externalTenantId },
    localId: team.id, externalId: department.id,
  });
}
