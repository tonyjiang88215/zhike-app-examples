import { createQiqiClient, type QiqiPath, type QiqiRequestOptions } from '@77-zhike/qiqi-openapi';
import { getCurrentUser, getWorkspaceConnection, kv } from '@77-zhike/app-sdk/server';
import { ERP_API_ORIGIN, ERP_IDENTITY_URL } from './erp/environment.js';
import { createDirectory } from './erp/directory.js';
import { exchangeQiqiPersonalToken, exchangeQiqiUserCode } from './erp/personal-token-exchange.js';
import { resolvePersonnel } from './personnel.js';
import { listLinkSets, lookupLink } from './zhike-open-api.js';

const PERSONAL_TOKEN_CACHE_VERSION = 1;
const PERSONAL_TOKEN_CACHE_SKEW_SECONDS = 60;
const PERSONAL_TOKEN_CACHE_MAX_TTL_SECONDS = 60 * 60;

type CachedPersonalToken = {
  version: typeof PERSONAL_TOKEN_CACHE_VERSION;
  accessToken: string;
  externalTenantId: string;
  externalUserId: string;
};

function personalTokenCacheKey(connection: { id: string; generation: string }, mapping: {
  linkId: string;
  revision: number;
}) {
  return `personal-token-v1:${connection.id}:${connection.generation}:${mapping.linkId}:${mapping.revision}`;
}

function cacheErrorCode(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  return /^runtime_kv_[a-z_]+$/.test(code) ? code : 'runtime_kv_unknown';
}

function parseCachedPersonalToken(value: string, expected: {
  externalTenantId: string;
  externalUserId: string;
}): CachedPersonalToken | null {
  try {
    const parsed = JSON.parse(value) as Partial<CachedPersonalToken>;
    if (parsed.version !== PERSONAL_TOKEN_CACHE_VERSION
      || typeof parsed.accessToken !== 'string' || !parsed.accessToken.trim()
      || parsed.accessToken.length > 65_536
      || parsed.externalTenantId !== expected.externalTenantId
      || parsed.externalUserId !== expected.externalUserId) return null;
    return parsed as CachedPersonalToken;
  } catch {
    return null;
  }
}

async function deleteCachedPersonalToken(key: string) {
  try {
    await kv.delete(key);
  } catch (error) {
    console.warn('qiqi_personal_token_cache_delete_failed', { code: cacheErrorCode(error) });
  }
}

async function readCachedPersonalToken(key: string, expected: {
  externalTenantId: string;
  externalUserId: string;
}) {
  try {
    const value = await kv.get(key);
    if (value === null) return null;
    const parsed = parseCachedPersonalToken(value, expected);
    if (parsed) return parsed;
    await deleteCachedPersonalToken(key);
  } catch (error) {
    console.warn('qiqi_personal_token_cache_read_failed', { code: cacheErrorCode(error) });
  }
  return null;
}

async function writeCachedPersonalToken(key: string, value: CachedPersonalToken, expiresIn: number | null) {
  if (expiresIn === null) return;
  const ttlInSeconds = Math.min(expiresIn - PERSONAL_TOKEN_CACHE_SKEW_SECONDS,
    PERSONAL_TOKEN_CACHE_MAX_TTL_SECONDS);
  if (!Number.isSafeInteger(ttlInSeconds) || ttlInSeconds < 1) return;
  try {
    await kv.set(key, JSON.stringify(value), { ttlInSeconds });
  } catch (error) {
    console.warn('qiqi_personal_token_cache_write_failed', { code: cacheErrorCode(error) });
  }
}

/** Connection 由智客托管；每次服务端调用重新读取，不在 App 或包里缓存。 */
export function getQiqiClientForWorkspace({ reuseIdentity = false } = {}) {
  return createQiqiClient({
    apiOrigin: ERP_API_ORIGIN,
    identityUrl: ERP_IDENTITY_URL,
    getAccessToken: () => getWorkspaceConnection().value,
    reuseIdentity,
  });
}

// 仅复用同一执行内的客户端实例；fresh Sandbox 和新客户端仍重读映射。
const personnelByClient = new WeakMap<ReturnType<typeof getQiqiClientForWorkspace>, Map<string, Promise<Awaited<ReturnType<typeof resolvePersonnel>>>>>();
function resolveClientPersonnel(workspaceMemberId: string, externalTenantId: string,
  client: ReturnType<typeof getQiqiClientForWorkspace>) {
  let mappings = personnelByClient.get(client);
  if (!mappings) { mappings = new Map(); personnelByClient.set(client, mappings); }
  const key = `${externalTenantId}:${workspaceMemberId}`;
  const current = mappings.get(key);
  if (current) return current;
  const pending = resolvePersonnel(workspaceMemberId, externalTenantId, { listLinkSets, lookupLink });
  mappings.set(key, pending);
  void pending.catch(() => { if (mappings.get(key) === pending) mappings.delete(key); });
  return pending;
}
/** 当前成员的已核定映射，仅在同一客户端实例内复用。 */
export function resolveCurrentUserPersonnel(client: ReturnType<typeof getQiqiClientForWorkspace>, externalTenantId: string) {
  return resolveClientPersonnel(getCurrentUser().workspaceMemberId, externalTenantId, client);
}

/**
 * 为智客 Workspace 成员建立企企个人客户端。
 *
 * workspaceMemberId 只能来自服务端可信上下文或 OpenAPI 回读的成员引用，不能接收前端传入的任意成员 ID。
 * 人员映射、登录资格、租户和 userinfo 必须全部一致；任一失败都不在这里回退 Workspace 身份。
 */
async function getQiqiClientForWorkspaceMember(workspaceMemberId: string,
  workspaceClient = getQiqiClientForWorkspace()) {
  const started = Date.now();
  let stage = 'read-workspace-context';
  try {
    const connection = getWorkspaceConnection();
    stage = 'read-workspace-identity';
    const context = await workspaceClient.readTenantIdentity(connection.value);
    stage = 'resolve-personnel-mapping';
    const mapping = await resolveClientPersonnel(workspaceMemberId, context.externalTenantId, workspaceClient);
    const cacheKey = personalTokenCacheKey(connection, mapping);
    stage = 'read-personal-token-cache';
    const cached = await readCachedPersonalToken(cacheKey, {
      externalTenantId: context.externalTenantId,
      externalUserId: mapping.externalId,
    });
    if (cached) {
      const cachedClient = createQiqiClient({ apiOrigin: ERP_API_ORIGIN, identityUrl: ERP_IDENTITY_URL,
        getAccessToken: () => cached.accessToken });
      stage = 'verify-cached-personal-identity';
      try {
        const identity = await cachedClient.readUserIdentity();
        if (identity.externalTenantId !== context.externalTenantId
          || identity.externalUserId !== mapping.externalId) {
          await deleteCachedPersonalToken(cacheKey);
          throw new Error('qiqi_personal_identity_mismatch');
        }
        console.warn('qiqi_personal_client_ready', {
          authSource: 'delegated', tokenCache: 'hit', elapsedMs: Date.now() - started,
        });
        return { client: cachedClient, mapping, externalTenantId: context.externalTenantId,
          authSource: 'delegated' as const };
      } catch (error) {
        if ((error as { status?: unknown }).status !== 401) throw error;
        await deleteCachedPersonalToken(cacheKey);
      }
    }
    stage = 'validate-login-person';
    const directory = createDirectory({ getToken: () => connection.value });
    const person = await directory.getLoginPerson(mapping.externalId);
    if (!person || person.id !== mapping.externalId || person.isLoginUser !== true || person.disabledTime != null) {
      throw new Error('qiqi_personal_identity_ineligible');
    }
    const createDelegatedClient = async () => {
      stage = 'exchange-personal-token';
      const personalToken = await exchangeQiqiPersonalToken({ workspaceIdToken: connection.protocol === 'oidc'
        ? connection.idToken : '', externalUserId: mapping.externalId });
      const client = createQiqiClient({ apiOrigin: ERP_API_ORIGIN, identityUrl: ERP_IDENTITY_URL,
        getAccessToken: () => personalToken.accessToken });
      stage = 'verify-personal-identity';
      const identity = await client.readUserIdentity();
      if (identity.externalTenantId !== context.externalTenantId || identity.externalUserId !== mapping.externalId) {
        throw new Error('qiqi_personal_identity_mismatch');
      }
      await writeCachedPersonalToken(cacheKey, { version: PERSONAL_TOKEN_CACHE_VERSION,
        accessToken: personalToken.accessToken, externalTenantId: context.externalTenantId,
        externalUserId: mapping.externalId }, personalToken.expiresIn);
      console.warn('qiqi_personal_client_ready', {
        authSource: 'delegated', tokenCache: 'miss', elapsedMs: Date.now() - started,
      });
      return { client, mapping, externalTenantId: context.externalTenantId,
        authSource: 'delegated' as const };
    };
    stage = 'read-workspace-user-identity';
    let workspaceIdentity;
    try {
      workspaceIdentity = await workspaceClient.readUserIdentity(connection.value);
    } catch (error) {
      if ((error as { message?: unknown }).message !== 'qiqi_user_identity_invalid') throw error;
      return await createDelegatedClient();
    }
    if (workspaceIdentity.externalTenantId !== context.externalTenantId
      || workspaceIdentity.externalUserId !== mapping.externalId) {
      return await createDelegatedClient();
    }
    console.warn('qiqi_personal_client_ready', {
      authSource: 'workspace-user', tokenCache: 'not-applicable', elapsedMs: Date.now() - started,
    });
    return { client: workspaceClient, mapping, externalTenantId: context.externalTenantId,
      authSource: 'workspace-user' as const };
  } catch (error) {
    const failure = error as { message?: unknown; code?: unknown; status?: unknown };
    const rawCode = typeof failure.code === 'string' ? failure.code
      : typeof failure.message === 'string' ? failure.message : '';
    console.error('qiqi_personal_client_failed', {
      stage,
      code: /^[a-z0-9_]{1,100}$/.test(rawCode) ? rawCode : 'qiqi_personal_client_failed',
      status: typeof failure.status === 'number' ? failure.status : undefined,
      elapsedMs: Date.now() - started,
    });
    throw error;
  }
}

/** 当前自然人的企企客户端；不得用于没有自然人调用上下文的 Webhook。 */
export async function getQiqiClientForCurrentUser(workspaceClient = getQiqiClientForWorkspace()) {
  return (await getQiqiClientForWorkspaceMember(getCurrentUser().workspaceMemberId, workspaceClient)).client;
}

/** 为当前智客用户换取一次性企企免登录 code，不将 Workspace 凭据暴露给前端。 */
export async function getQiqiLoginCodeForCurrentUser() {
  const currentUser = getCurrentUser();
  const connection = getWorkspaceConnection();
  const workspaceClient = getQiqiClientForWorkspace();
  const context = await workspaceClient.readTenantRoutingIdentity(connection.value);
  const mapping = await resolvePersonnel(currentUser.workspaceMemberId, context.externalTenantId,
    { listLinkSets, lookupLink });
  const directory = createDirectory({ getToken: () => connection.value });
  const person = await directory.getLoginPerson(mapping.externalId);
  if (!person || person.id !== mapping.externalId || person.isLoginUser !== true || person.disabledTime != null) {
    throw new Error('qiqi_personal_identity_ineligible');
  }
  const { code } = await exchangeQiqiUserCode({
    workspaceIdToken: connection.protocol === 'oidc' ? connection.idToken : '',
    externalUserId: mapping.externalId,
  });
  return { code, clusterId: context.externalClusterId };
}

async function request(client: ReturnType<typeof createQiqiClient>, path: QiqiPath, payload: object,
  options?: QiqiRequestOptions) {
  const started = Date.now();
  const objectType = (payload as { objectType?: unknown }).objectType;
  console.warn('qiqi_erp_request_started', {
    path, objectType: typeof objectType === 'string' ? objectType : 'missing',
  });
  try {
    const result = await client.request(path, payload, options);
    console.warn('qiqi_erp_request_completed', { path,
      objectType: typeof objectType === 'string' ? objectType : 'missing', elapsedMs: Date.now() - started });
    return result;
  } catch (error) {
    const failure = error as { message?: unknown; status?: unknown; erpCode?: unknown; erpDetails?: unknown };
    console.error('qiqi_erp_request_failed', { path, elapsedMs: Date.now() - started,
      code: typeof failure.message === 'string' && /^[a-z0-9_]{1,100}$/.test(failure.message)
        ? failure.message : 'qiqi_transport_error',
      status: typeof failure.status === 'number' ? failure.status : undefined,
      erpCode: typeof failure.erpCode === 'string' ? failure.erpCode : undefined,
      details: failure.erpDetails });
    throw error;
  }
}

// 兼容既有领域层的原始 ERP 响应；具体字段仍须由各业务 parser 校验。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function erp<T = any>(path: QiqiPath, payload: object, options?: QiqiRequestOptions): Promise<T> {
  return await request(getQiqiClientForWorkspace(), path, payload, options) as T;
}

/** 用户在客户/商机页面触发的业务请求；绝不回退到其他企企人员。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function erpForCurrentUser<T = any>(path: QiqiPath, payload: object,
  options?: QiqiRequestOptions): Promise<T> {
  return await (await createCurrentUserErp())<T>(path, payload, options);
}

/** 在一次 Server Function 执行内复用同一客户端；跨执行只复用经 KV TTL 和 userinfo 重验的个人 token。 */
export async function createCurrentUserErp(workspaceClient = getQiqiClientForWorkspace()) {
  const client = await getQiqiClientForCurrentUser(workspaceClient);
  return async function currentUserErp<T = unknown>(path: QiqiPath, payload: object,
    options?: QiqiRequestOptions): Promise<T> {
    return await request(client, path, payload, options) as T;
  };
}

/**
 * Webhook 等机器触发场景按业务记录中的 Workspace 成员建立企企个人执行身份。
 * 调用方可显式决定某类映射缺失是否降级，但本函数自身始终 fail closed。
 */
export async function createWorkspaceMemberErp(workspaceMemberId: string) {
  const { client, mapping, externalTenantId, authSource } = await getQiqiClientForWorkspaceMember(workspaceMemberId);
  return {
    mapping,
    externalTenantId,
    authSource,
    erp: async function workspaceMemberErp<T = unknown>(path: QiqiPath, payload: object,
      options?: QiqiRequestOptions): Promise<T> {
      return await request(client, path, payload, options) as T;
    },
  };
}
