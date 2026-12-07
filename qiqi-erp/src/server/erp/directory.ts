import { createQiqiClient } from './client.js';
import { queryQiqiErpList as queryErpList, type QiqiErpFieldSpec as ErpFieldSpec } from '@77-zhike/app-sdk/server';
import { ERP_API_ORIGIN, ERP_ENVIRONMENT_KEY, ERP_IDENTITY_URL } from './environment.js';

/** 人员绑定只消费这些字段；不向页面透传 ERP 原始档案。 */
export type EntityLabel = { id: string; code: string | null; name: string };
export type Person = EntityLabel & {
  statusId: string | null;
  isBizUser: boolean | null;
  isLoginUser: boolean | null;
  mobile: string | null;
  email: string | null;
  /** 暂保留 ERP 原值；实际日期格式与候选资格留待只读联调确认。 */
  disabledTime: string | number | null;
  department: EntityLabel | null;
};
export type Department = EntityLabel & {
  parent: EntityLabel | null;
  disabledTime: string | number | null;
};
export type DirectoryContext = {
  environmentKey: string;
  externalTenantId: string;
  externalTenantName: string;
};
export type DirectoryPage<T> = { items: T[]; total: number; nextOffset: number | null };

type Options = { getToken: () => string; fetchImpl?: typeof fetch };
type JsonObject = Record<string, unknown>;
const API_ORIGIN = ERP_API_ORIGIN;
const IDENTITY_URL = ERP_IDENTITY_URL;
const LABEL_FIELDS = ['id', 'code', 'name'];
/** 按 ID 批量读取时每块容纳的 ID 数；取接口单页上限，保证请求数不会多于全量翻页。 */
const ID_CHUNK = 100;
/** 平台连接层的四个具体原因，原样透出给调用方与界面。 */
const CONNECTION_CODES: readonly string[] = ['connection_not_configured', 'connection_not_connected',
  'connection_credential_unavailable', 'connection_temporarily_unavailable'];
// isLoginUser 只支持作为 User 查询条件，不能放进 fields 投影；登录资格由带过滤条件的查询结果证明。
const USER_FIELDS = [...LABEL_FIELDS, 'statusId', 'isBizUser', 'mobile', 'email', 'disabledTime',
  { fieldName: 'department', fields: LABEL_FIELDS }];
const LOGIN_USER_FIELDS = [...LABEL_FIELDS, 'disabledTime'];
const DEPARTMENT_FIELDS = [...LABEL_FIELDS, 'disabledTime',
  { fieldName: 'parent', fields: LABEL_FIELDS }];

export class DirectoryError extends Error {
  readonly status?: number;
  constructor(code: string, status?: number) {
    super(code);
    this.name = 'DirectoryError';
    this.status = status;
  }
}

function fail(code: string): never { throw new DirectoryError(code); }
function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('qiqi_invalid_response');
  return value as JsonObject;
}
function requiredString(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) fail('qiqi_invalid_response');
  return value;
}
function nullableString(value: unknown): string | null {
  if (value == null) return null;
  return requiredString(value);
}
function nullableContact(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return fail('qiqi_invalid_response');
  return value.trim() || null;
}
function label(value: unknown): EntityLabel {
  const row = object(value);
  return { id: requiredString(row.id), code: nullableString(row.code), name: requiredString(row.name) };
}
function nullableLabel(value: unknown): EntityLabel | null { return value == null ? null : label(value); }
function disabledTime(value: unknown): string | number | null {
  if (value == null) return null;
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return value;
  return fail('qiqi_invalid_response');
}
function person(value: unknown): Person {
  const row = object(value);
  if (row.isBizUser != null && typeof row.isBizUser !== 'boolean') fail('qiqi_invalid_response');
  if (row.isLoginUser != null && typeof row.isLoginUser !== 'boolean') fail('qiqi_invalid_response');
  return { ...label(row), statusId: nullableString(row.statusId), isBizUser: row.isBizUser == null ? null : row.isBizUser as boolean,
    isLoginUser: row.isLoginUser == null ? null : row.isLoginUser as boolean,
    mobile: nullableContact(row.mobile), email: nullableContact(row.email),
    disabledTime: disabledTime(row.disabledTime), department: nullableLabel(row.department) };
}
function department(value: unknown): Department {
  const row = object(value);
  return { ...label(row), parent: nullableLabel(row.parent), disabledTime: disabledTime(row.disabledTime) };
}
function paging(input: unknown): { offset: number; limit: number; search?: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('qiqi_invalid_query');
  const query = input as JsonObject;
  if (Object.keys(query).some(key => !['offset', 'limit', 'query'].includes(key))) fail('qiqi_invalid_query');
  const offset = query.offset ?? 0;
  const limit = query.limit ?? 20;
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0
    || typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail('qiqi_invalid_query');
  if (query.query !== undefined) {
    if (typeof query.query !== 'string' || query.query.length > 128) fail('qiqi_invalid_query');
    if (/[\\%_\x00-\x1f\x7f]/u.test(query.query)) fail('qiqi_invalid_search_characters');
  }
  return { offset, limit, ...(typeof query.query === 'string' && query.query.trim() ? { search: query.query.trim() } : {}) };
}

function validateId(id: unknown): asserts id is string {
  // ERP 历史 ID 可含 ]；只接受单个字面值，拒绝引号、转义、空白及控制字符。
  if (typeof id !== 'string' || !id || id.length > 64 || /[\s'"\\\x00-\x1f\x7f]/u.test(id)) fail('qiqi_invalid_id');
}

function exactCriteria(field: unknown, value: unknown): { criteriaStr: string; variables: Record<string, unknown> } {
  if (!['name', 'mobile', 'email'].includes(String(field))
    || typeof value !== 'string' || !value.trim() || value.length > 320
    || /[\x00-\x1f\x7f]/u.test(value)) fail('qiqi_invalid_query');
  return { criteriaStr: `${field} = :value`, variables: { value: value.trim() } };
}

export function createDirectory({ getToken, fetchImpl = fetch }: Options) {
  function currentToken(): string {
    let token: string;
    try { token = getToken(); }
    catch (error) {
      // getWorkspaceConnection() 会带具体原因（connection_not_connected / connection_not_configured /
      // connection_credential_unavailable / connection_temporarily_unavailable），
      // 它直接决定下一步该"重新连接"、"找 Console 配置"还是"等平台恢复"，因此**原样透出**，
      // 不能压成笼统的一个码 —— 否则界面只能说"连接不可用"，用户不知道该做什么。
      const code = (error as { code?: unknown } | null)?.code;
      throw new DirectoryError(typeof code === 'string' && CONNECTION_CODES.includes(code) ? code : 'qiqi_connection_unavailable');
    }
    if (typeof token !== 'string' || !token.trim()) {
      throw new DirectoryError('connection_credential_unavailable');
    }
    return token;
  }
  const client = createQiqiClient({ apiOrigin: API_ORIGIN, identityUrl: IDENTITY_URL,
    getAccessToken: currentToken, fetchImpl });

  async function requestList(input: {
    objectType: 'User' | 'Department';
    fields: readonly ErpFieldSpec[];
    criteriaStr?: string;
    variables?: Record<string, unknown>;
    firstResult: number;
    maxResult: number;
  }): Promise<{ list: unknown[]; total: number }> {
    try {
      return await queryErpList(client, input);
    } catch (error) {
      if (error instanceof DirectoryError) throw error;
      const failure = error as { message?: unknown; status?: unknown; name?: unknown;
        erpCode?: unknown; erpDetails?: unknown };
      if (typeof failure.status === 'number') throw new DirectoryError('qiqi_http_error', failure.status);
      if (
        failure.message === 'qiqi_business_failed'
        || failure.message === 'qiqi_object_access_denied'
        || failure.message === 'qiqi_access_denied'
        || failure.message === 'qiqi_validation_failed'
        || failure.message === 'qiqi_invalid_request'
        || failure.message === 'qiqi_conflict'
      ) {
        console.error('qiqi_directory_request_failed', {
          code: failure.message,
          erpCode: typeof failure.erpCode === 'string' ? failure.erpCode : undefined,
          details: failure.erpDetails,
        });
        throw new DirectoryError('qiqi_business_error');
      }
      if (failure.message === 'qiqi_envelope_invalid' || failure.message === 'qiqi_response_too_large') {
        throw new DirectoryError('qiqi_invalid_response');
      }
      throw new DirectoryError(failure.name === 'AbortError' || failure.name === 'TimeoutError'
        ? 'qiqi_timeout' : 'qiqi_transport_error');
    }
  }

  async function list<T>(objectType: 'User' | 'Department', input: unknown,
    project: (row: unknown) => T, filter?: { criteriaStr: string; variables: Record<string, unknown> }, loginOnly = false,
    fields: readonly ErpFieldSpec[] = objectType === 'User' ? USER_FIELDS : DEPARTMENT_FIELDS): Promise<DirectoryPage<T>> {
    const { offset, limit, search } = paging(input);
    const searchFilter = filter ?? (search === undefined
      ? undefined
      : { criteriaStr: '(name like :searchPattern or code like :searchPattern)', variables: { searchPattern: `%${search}%` } });
    const criteriaStr = loginOnly
      ? `isLoginUser = true${searchFilter ? ` and ${searchFilter.criteriaStr}` : ''}`
      : searchFilter?.criteriaStr;
    const { list: rows, total } = await requestList({
      objectType,
      fields,
      firstResult: offset,
      maxResult: limit,
      ...(criteriaStr === undefined ? {} : { criteriaStr }),
      ...(searchFilter ? { variables: searchFilter.variables } : {}),
    });
    if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total < 0
      || rows.length > limit || (rows.length === 0 && offset < total)
      || (rows.length > 0 && offset + rows.length > total)) fail('qiqi_invalid_page');
    const items = rows.map(project);
    return { items, total, nextOffset: items.length && offset + items.length < total ? offset + items.length : null };
  }

  async function get<T extends EntityLabel>(objectType: 'User' | 'Department', id: unknown,
    project: (row: unknown) => T): Promise<T | null> {
    validateId(id);
    const page = await list(objectType, { offset: 0, limit: 2 }, project, { criteriaStr: 'id = :id', variables: { id } });
    if (page.total > 1 || page.items.some(row => row.id !== id)) fail('qiqi_identity_mismatch');
    return page.items[0] ?? null;
  }

  async function getLoginPerson(id: unknown): Promise<Person | null> {
    validateId(id);
    const page = await list('User', { offset: 0, limit: 2 }, person, { criteriaStr: 'id = :id', variables: { id } }, true, LOGIN_USER_FIELDS);
    if (page.total > 1 || page.items.some(row => row.id !== id)) fail('qiqi_identity_mismatch');
    return page.items[0] ? { ...page.items[0], isLoginUser: true } : null;
  }

  /**
   * 按稳定 ID 批量读取，供"只回显已绑定条目"使用。
   */
  async function getMany<T extends EntityLabel>(objectType: 'User' | 'Department', ids: readonly unknown[],
    project: (row: unknown) => T): Promise<Map<string, T>> {
    const unique: string[] = [];
    const requested = new Set<string>();
    for (const value of ids) {
      validateId(value);
      if (!requested.has(value)) { requested.add(value); unique.push(value); }
    }
    const found = new Map<string, T>();
    for (let start = 0; start < unique.length; start += ID_CHUNK) {
      const chunk = unique.slice(start, start + ID_CHUNK);
      const page = await list(objectType, { offset: 0, limit: chunk.length }, project,
        { criteriaStr: 'id in :ids', variables: { ids: chunk } });
      for (const row of page.items) {
        // 只接受本次请求范围内的 ID，且不允许重复，避免上游错配被当成正常回显。
        if (!requested.has(row.id) || found.has(row.id)) fail('qiqi_identity_mismatch');
        found.set(row.id, row);
      }
    }
    return found;
  }

  return {
    async getContext(): Promise<DirectoryContext> {
      try {
        const row = await client.readTenantIdentity();
        return { environmentKey: ERP_ENVIRONMENT_KEY, ...row };
      } catch (error) {
        if (error instanceof DirectoryError) throw error;
        const failure = error as { message?: unknown; status?: unknown; name?: unknown };
        if (typeof failure.status === 'number') throw new DirectoryError('qiqi_http_error', failure.status);
        if (failure.message === 'qiqi_identity_invalid') throw new DirectoryError('qiqi_invalid_response');
        throw new DirectoryError(failure.name === 'AbortError' || failure.name === 'TimeoutError'
          ? 'qiqi_timeout' : 'qiqi_transport_error');
      }
    },
    listPeople: (input: unknown = {}) => list('User', input, person),
    // 候选资格在 ERP 分页前过滤；目录与已有绑定回显不受此条件影响。
    listLoginPeople: async (input: unknown = {}) => {
      const page = await list('User', input, person, undefined, true);
      return { ...page, items: page.items.map(row => ({ ...row, isLoginUser: true })) };
    },
    listLoginPeopleByRule: (field: 'name' | 'mobile' | 'email', value: string, input: unknown = {}) =>
      list('User', input, person, exactCriteria(field, value), true)
        .then(page => ({ ...page, items: page.items.map(row => ({ ...row, isLoginUser: true })) })),
    getPerson: (id: unknown) => get('User', id, person),
    getLoginPerson,
    /** 批量取人员名称：只回显已绑定条目，避免为几个名字扫全表。 */
    getPeople: (ids: readonly unknown[]) => getMany('User', ids, person),
    listDepartments: (input: unknown = {}) => list('Department', input, department),
    listDepartmentsByName: (value: string, input: unknown = {}) =>
      list('Department', input, department, exactCriteria('name', value)),
    getDepartment: (id: unknown) => get('Department', id, department),
    getDepartments: (ids: readonly unknown[]) => getMany('Department', ids, department),
  };
}
