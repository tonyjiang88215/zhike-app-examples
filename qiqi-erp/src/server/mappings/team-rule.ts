import type { Department, DirectoryPage } from '../erp/directory.js';
import type { Link, WorkspaceTeam } from '../zhike-open-api.js';
import { allDirectoryPages } from './directory-pages.js';

export type TeamRuleStatus = 'ready' | 'mapped' | 'review' | 'missing';
export type TeamRuleRow = {
  localId: string;
  localLabel: string;
  externalId: string | null;
  externalLabel: string;
  status: TeamRuleStatus;
  reason: string;
};

export const normalizeTeamName = (value: string) => value.trim();
export const eligibleDepartment = (department: Department) => department.disabledTime === null;
const departmentLabel = (department: Department) => `${department.name}${department.code ? ` · ${department.code}` : ''}`;

export async function allDepartments(load: (input: { offset: number; limit: number }) => Promise<DirectoryPage<Department>>) {
  return allDirectoryPages(load);
}

export function teamRuleRows(teams: readonly WorkspaceTeam[], departments: readonly Department[],
  links: readonly Link[], setId: string | null): TeamRuleRow[] {
  const teamIds = new Set<string>();
  const activeTeamsByName = new Map<string, WorkspaceTeam[]>();
  for (const team of teams) {
    if (teamIds.has(team.id)) throw new Error('mapping_identity_mismatch');
    teamIds.add(team.id);
    if (team.status !== 'active') continue;
    const name = normalizeTeamName(team.name);
    if (name) activeTeamsByName.set(name, [...(activeTeamsByName.get(name) ?? []), team]);
  }

  const departmentsById = new Map<string, Department>();
  const activeDepartmentsByName = new Map<string, Department[]>();
  for (const department of departments) {
    if (departmentsById.has(department.id)) throw new Error('mapping_identity_mismatch');
    departmentsById.set(department.id, department);
    if (!eligibleDepartment(department)) continue;
    const name = normalizeTeamName(department.name);
    if (name) activeDepartmentsByName.set(name, [...(activeDepartmentsByName.get(name) ?? []), department]);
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

  return teams.map(team => {
    const existing = linkedLocal.get(team.id);
    if (existing) return {
      localId: team.id, localLabel: team.name, externalId: existing.externalId,
      externalLabel: departmentsById.has(existing.externalId)
        ? departmentLabel(departmentsById.get(existing.externalId)!) : existing.externalId,
      status: 'mapped' as const, reason: '已有关联，不会覆盖',
    };
    const base = { localId: team.id, localLabel: team.name, externalId: null, externalLabel: '—' };
    if (team.status !== 'active') return { ...base, status: 'review' as const, reason: '智客团队已停用' };
    const name = normalizeTeamName(team.name);
    if (!name) return { ...base, status: 'missing' as const, reason: '智客团队名称为空' };
    if ((activeTeamsByName.get(name) ?? []).length !== 1) {
      return { ...base, status: 'review' as const, reason: '智客存在同名团队' };
    }
    const matches = activeDepartmentsByName.get(name) ?? [];
    if (!matches.length) return { ...base, status: 'missing' as const, reason: '企企无同名启用部门' };
    if (matches.length !== 1) return { ...base, status: 'review' as const, reason: `企企存在 ${matches.length} 个同名部门` };
    const department = matches[0];
    if (!department) throw new Error('mapping_identity_mismatch');
    if (linkedExternal.has(department.id)) return { ...base, externalId: department.id,
      externalLabel: departmentLabel(department), status: 'review' as const,
      reason: '企企部门已关联其他智客团队' };
    return { ...base, externalId: department.id, externalLabel: departmentLabel(department),
      status: 'ready' as const, reason: '名称一致 · 双方唯一' };
  });
}

export function teamRuleSummary(rows: readonly TeamRuleRow[]) {
  return { ready: rows.filter(row => row.status === 'ready').length,
    mapped: rows.filter(row => row.status === 'mapped').length,
    review: rows.filter(row => row.status === 'review').length,
    missing: rows.filter(row => row.status === 'missing').length };
}
