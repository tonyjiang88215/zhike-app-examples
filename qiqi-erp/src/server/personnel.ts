import type { LinkSet, Link, LinkSetQuery } from './zhike-api.js';
import { ERP_ENVIRONMENT_KEY } from './erp/environment.js';

/** 只消费当前合并 App 自有的人员关系；不得复制关系或回退 OAuth 用户。 */
export async function resolvePersonnel(localId: string, externalTenantId: string, ports: {
  listLinkSets(query: LinkSetQuery): Promise<Readonly<{ items: LinkSet[]; nextCursor: string | null }>>;
  lookupLink(setId: string, query: { localId: string } | { externalId: string }): Promise<Readonly<Link>>;
}, direction: 'local' | 'external' = 'local') {
  if (!localId || !externalTenantId) throw new Error('mapping_identity_missing');
  const page = await ports.listLinkSets({ owner: 'owned', key: 'qiqi-personnel', localType: 'member',
    externalSystemKey: 'qiqi-erp', externalType: 'User', environmentKey: ERP_ENVIRONMENT_KEY, externalTenantId, limit: 100 });
  // 不任意选择同名集合；超过当前有界页时显式失败。
  if (page.nextCursor) throw new Error('mapping_set_ambiguous');
  const sets = page.items.filter(set => set.ownerKind === 'app');
  if (sets.length !== 1) throw new Error('personnel_mapping_not_configured');
  const set = sets[0];
  if (!set) throw new Error('personnel_mapping_not_configured');
  if (set.status !== 'active' || set.localType.kind !== 'member' || set.externalType !== 'User'
    || set.externalTenantId !== externalTenantId || set.environmentKey !== ERP_ENVIRONMENT_KEY
    || set.externalSystemKey !== 'qiqi-erp' || set.key !== 'qiqi-personnel') throw new Error('mapping_scope_mismatch');
  let link: Link;
  try {
    link = await ports.lookupLink(set.id, direction === 'local' ? { localId } : { externalId: localId });
  } catch (error) {
    const failure = error as { status?: unknown; code?: unknown; message?: unknown };
    if (failure.status === 404 || failure.code === 'not_found' || failure.message === 'not_found') {
      throw new Error('personnel_mapping_missing');
    }
    throw error;
  }
  if ((direction === 'local' ? link.localId : link.externalId) !== localId || link.setId !== set.id || !link.externalId) throw new Error('mapping_identity_mismatch');
  return { setId: set.id, linkId: link.id, revision: link.revision, localId: link.localId, externalId: link.externalId };
}
