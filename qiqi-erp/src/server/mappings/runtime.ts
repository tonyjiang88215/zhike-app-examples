import * as platform from '../zhike-open-api.js';
import { createPersonnelService } from '../personnel/service.js';
import { runtimeDirectory } from '../erp/runtime.js';
import { ERP_ENVIRONMENT_KEY } from '../erp/environment.js';

export type MappingKind = 'member' | 'team';
export function mappingRuntime(kind: MappingKind) {
  if (kind !== 'member' && kind !== 'team') throw new Error('mapping_invalid_kind');
  const directory = runtimeDirectory();
  return createPersonnelService({
    kind, environmentKey: ERP_ENVIRONMENT_KEY,
    platform: { ...platform, getMember: async id => {
      if (kind === 'member') return platform.getMember(id);
      const team = await platform.getTeam(id);
      return { id: team.id, displayName: team.name, status: team.status,
        mobile: null, primaryEmailAddress: null };
    } },
    directory: { getContext: () => directory.getContext(), getPerson: async id => {
      if (kind === 'member') return directory.getPerson(id);
      const department = await directory.getDepartment(id);
      return department ? { ...department, statusId: null, isBizUser: null, isLoginUser: null, mobile: null, email: null,
        department: department.parent } : null;
    } },
  });
}
