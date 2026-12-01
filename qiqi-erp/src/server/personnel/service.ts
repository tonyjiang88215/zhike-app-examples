import type * as OpenApi from '../zhike-open-api.js';
import type { createDirectory } from '../erp/directory.js';

type Platform = Pick<typeof OpenApi, 'listLinkSets' | 'getLinkSet' | 'createLinkSet' | 'createLink'
  | 'listLinks' | 'getLink' | 'updateLink' | 'deleteLink' | 'lookupLink' | 'getMember'>;
type Directory = Pick<ReturnType<typeof createDirectory>, 'getContext' | 'getPerson'>;
/** 页面读取时的非敏感目标，只用于检测重连，不作为授权或路由依据。 */
export type MappingTarget = { environmentKey: string; externalTenantId: string };
export type CreateBindingInput = { target: MappingTarget; localId: string; externalId: string };
export type BindingIdentity = { setId: string; linkId: string };
export type RemoveBindingInput = BindingIdentity & { expectedRevision: number };
export type UpdateBindingInput = RemoveBindingInput & { localId: string; externalId: string };
export type ListBindingsInput = { setId: string; cursor?: string; limit?: number };
type Data = Record<string, unknown>;

export class PersonnelMappingError extends Error {
  constructor(code: string) { super(code); this.name = 'PersonnelMappingError'; }
}
function fail(code: string): never { throw new PersonnelMappingError(code); }
function fields(input: unknown, allowed: string[]): Data {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !allowed.includes(key))) fail('mapping_invalid_input');
  return input as Data;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !value || value.trim() !== value || value.length > 256
    || /[\x00-\x1f\x7f]/u.test(value)) fail('mapping_invalid_id');
  return value;
}
function target(value: unknown): MappingTarget {
  const data = fields(value, ['environmentKey', 'externalTenantId']);
  return { environmentKey: id(data.environmentKey), externalTenantId: id(data.externalTenantId) };
}
function revision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) fail('mapping_invalid_revision');
  return value;
}
function isMissing(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'status' in error && error.status === 404;
}
function sameTarget(left: MappingTarget, right: MappingTarget): boolean {
  return left.environmentKey === right.environmentKey && left.externalTenantId === right.externalTenantId;
}
const SYSTEM = 'qiqi-erp';

/** 只编排现有 API；唯一约束、原子条件写和授权始终由平台负责。 */
export function createPersonnelService({ platform, directory, environmentKey, kind = 'member' }: {
  platform: Platform; directory: Directory; environmentKey: string; kind?: 'member' | 'team';
}) {
  const KEY = kind === 'member' ? 'qiqi-personnel' : 'qiqi-departments';
  const EXTERNAL_TYPE = kind === 'member' ? 'User' : 'Department';
  function checkScope(set: Readonly<OpenApi.LinkSet>, expected: MappingTarget) {
    if (set.key !== KEY || set.localType.kind !== kind || set.externalSystemKey !== SYSTEM
      || set.externalType !== EXTERNAL_TYPE || !sameTarget(set, expected)
      || set.environmentKey !== environmentKey || set.ownerKind !== 'app' || set.status !== 'active') {
      fail('mapping_set_scope_mismatch');
    }
  }

  async function findSet(expected: MappingTarget): Promise<Readonly<OpenApi.LinkSet> | null> {
    if (expected.environmentKey !== environmentKey) fail('mapping_set_scope_mismatch');
    const page = await platform.listLinkSets({ owner: 'owned', key: KEY, localType: kind,
      externalSystemKey: SYSTEM, externalType: EXTERNAL_TYPE, ...expected, limit: 2 });
    if (page.nextCursor || page.items.length > 1) fail('mapping_set_ambiguous');
    const set = page.items[0] ?? null;
    if (set) checkScope(set, expected);
    return set;
  }

  async function ownedSet(setId: string): Promise<Readonly<OpenApi.LinkSet>> {
    const set = await platform.getLinkSet(setId);
    checkScope(set, { environmentKey, externalTenantId: set.externalTenantId });
    // GET 可能返回已共享集合；管理入口还要确认它在当前 App 的 owned 查询中。
    const owned = await findSet({ environmentKey, externalTenantId: set.externalTenantId });
    if (set.id !== setId || owned?.id !== setId) fail('mapping_set_not_owned');
    return set;
  }

  async function readMember(memberId: unknown): Promise<Readonly<OpenApi.WorkspaceMember> | null> {
    const selectedId = id(memberId);
    try {
      const member = await platform.getMember(selectedId);
      if (member.id !== selectedId) fail('mapping_identity_mismatch');
      return member;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async function validatePair(localId: string, externalId: string) {
    if (!(await readMember(localId))) fail('mapping_member_not_found');
    const person = await directory.getPerson(externalId);
    if (!person) fail('mapping_person_not_found');
    if (person.id !== externalId) fail('mapping_identity_mismatch');
  }

  async function currentTarget(expected: MappingTarget): Promise<MappingTarget> {
    const current = await directory.getContext();
    if (current.environmentKey !== environmentKey || !sameTarget(current, expected)) fail('mapping_connection_changed');
    return { environmentKey: current.environmentKey, externalTenantId: current.externalTenantId };
  }

  async function lookup(setId: string, query: OpenApi.LinkLookup): Promise<Readonly<OpenApi.Link>> {
    await ownedSet(setId);
    try {
      const link = await platform.lookupLink(setId, query);
      if (link.setId !== setId || (query.localId !== undefined && link.localId !== query.localId)
        || (query.externalId !== undefined && link.externalId !== query.externalId)) fail('mapping_identity_mismatch');
      return link;
    } catch (error) {
      if (isMissing(error)) fail('mapping_binding_not_found');
      throw error;
    }
  }

  return {
    /**
     * 调用方若已解析过连接上下文就直接传入，避免同一次页面加载重复读 userinfo。
     * 不传时行为与原来一致（自行读取），因此仍可直接调用。
     */
    async discover(context?: MappingTarget) {
      const current = context ?? await directory.getContext();
      return findSet({ environmentKey: current.environmentKey, externalTenantId: current.externalTenantId });
    },
    readMember,
    async createBinding(input: CreateBindingInput) {
      const data = fields(input, ['target', 'localId', 'externalId']);
      const localId = id(data.localId);
      const externalId = id(data.externalId);
      const expected = await currentTarget(target(data.target));
      await validatePair(localId, externalId);
      let set = await findSet(expected);
      if (!set) {
        set = await platform.createLinkSet({ key: KEY, name: kind === 'member' ? '企企人员映射' : '企企部门映射', localType: { kind },
          externalSystemKey: SYSTEM, externalType: EXTERNAL_TYPE, ...expected });
        checkScope(set, expected);
      }
      return platform.createLink(set.id, { localId, externalId });
    },
    async listBindings(input: ListBindingsInput) {
      const data = fields(input, ['setId', 'cursor', 'limit']);
      const setId = id(data.setId);
      const limit = data.limit ?? 20;
      if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail('mapping_invalid_page');
      if (data.cursor !== undefined && (typeof data.cursor !== 'string' || !data.cursor || data.cursor.length > 4096)) fail('mapping_invalid_page');
      const cursor = data.cursor as string | undefined;
      await ownedSet(setId);
      return platform.listLinks(setId, { limit, ...(cursor === undefined ? {} : { cursor }) });
    },
    async getBinding(input: BindingIdentity) {
      const data = fields(input, ['setId', 'linkId']);
      const setId = id(data.setId);
      const linkId = id(data.linkId);
      await ownedSet(setId);
      return platform.getLink(setId, linkId);
    },
    async updateBinding(input: UpdateBindingInput) {
      const data = fields(input, ['setId', 'linkId', 'localId', 'externalId', 'expectedRevision']);
      const setId = id(data.setId);
      const linkId = id(data.linkId);
      const localId = id(data.localId);
      const externalId = id(data.externalId);
      const expectedRevision = revision(data.expectedRevision);
      const set = await ownedSet(setId);
      await currentTarget({ environmentKey: set.environmentKey, externalTenantId: set.externalTenantId });
      await validatePair(localId, externalId);
      return platform.updateLink(setId, linkId, { localId, externalId }, { expectedRevision });
    },
    async removeBinding(input: RemoveBindingInput) {
      const data = fields(input, ['setId', 'linkId', 'expectedRevision']);
      const setId = id(data.setId);
      const linkId = id(data.linkId);
      const expectedRevision = revision(data.expectedRevision);
      await ownedSet(setId);
      // 仅解除 Link，不依赖 ERP 在线，也不删智客/ERP 人员。
      await platform.deleteLink(setId, linkId, { expectedRevision });
    },
    async resolveExternal(input: { setId: string; localId: string }) {
      const data = fields(input, ['setId', 'localId']);
      return (await lookup(id(data.setId), { localId: id(data.localId) })).externalId;
    },
    async resolveLocal(input: { setId: string; externalId: string }) {
      const data = fields(input, ['setId', 'externalId']);
      return (await lookup(id(data.setId), { externalId: id(data.externalId) })).localId;
    },
  };
}
