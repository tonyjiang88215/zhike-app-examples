import { summarizeErpError } from './error.js';

export { summarizeErpError } from './error.js';

export type QiqiClientOptions = {
  /** 当前企企 OpenAPI HTTPS origin；与 OAuth Provider 必须属于同一环境。 */
  apiOrigin: string;
  /** 当前企企 IDPS userinfo HTTPS URL；返回租户身份，不返回可持久化凭据。 */
  identityUrl: string;
  /** 每次调用从平台 Connection 获取短期 token；包内不缓存。 */
  getAccessToken: () => string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** 仅当客户端属于一次执行时开启；同 Token 的身份快照复用，失败不缓存。 */
  reuseIdentity?: boolean;
};

export type QiqiPath = '/v2/list' | '/v2/add' | '/v2/update' | '/v2/delete' | '/v2/reportdefinition';
export type QiqiRequestOptions = {
  /** 企企新增单据默认自动提交；只有显式开启才保存为草稿。 */
  saveAsDraft?: boolean;
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function safeCode(value: unknown) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : 'unknown';
}

function businessCode(value: unknown) {
  const item = record(value);
  if (!item) return 'unknown';
  const error = record(item.error);
  for (const candidate of [item.code, item.errorCode, error?.code, error?.errorCode]) {
    if (candidate !== undefined) return safeCode(candidate);
  }
  if (Array.isArray(item.errors)) {
    for (const entry of item.errors.slice(0, 5)) {
      const row = record(entry);
      if (!row) continue;
      const candidate = row.code ?? row.errorCode ?? record(row.error)?.code;
      if (candidate !== undefined) return safeCode(candidate);
    }
  }
  return 'unknown';
}

function failure(message: string, erpCode: string, details: unknown, status?: number) {
  return Object.assign(new Error(message), { erpCode, erpDetails: details, ...(status === undefined ? {} : { status }) });
}

function denied(value: unknown) {
  if (typeof value === 'string') return value.includes('对象不允许访问');
  const item = record(value);
  return [item?.message, item?.msg, item?.errorMessage]
    .some(candidate => typeof candidate === 'string' && candidate.includes('对象不允许访问'));
}

function httpsUrl(value: string, allowPath: boolean) {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new TypeError('qiqi_endpoint_invalid'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash
    || (!allowPath && parsed.pathname !== '/')) throw new TypeError('qiqi_endpoint_invalid');
  return parsed;
}

async function boundedJson(response: Response): Promise<unknown> {
  const body = await response.text();
  if (body.length > 512 * 1024) throw failure('qiqi_response_too_large', 'unknown', null);
  try { return JSON.parse(body); } catch { return null; }
}

/** 无 Node/智客 SDK 依赖的企企 OAuth2 OpenAPI 客户端。 */
export function createQiqiClient({ apiOrigin, identityUrl, getAccessToken, fetchImpl = fetch,
  timeoutMs = 10_000, reuseIdentity = false }: QiqiClientOptions) {
  const api = httpsUrl(apiOrigin, false).origin;
  const identity = httpsUrl(identityUrl, true).toString();
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new TypeError('qiqi_timeout_invalid');

  async function request(path: QiqiPath, payload: object, options: QiqiRequestOptions = {}) {
    if (options.saveAsDraft !== undefined && typeof options.saveAsDraft !== 'boolean') {
      throw new TypeError('qiqi_request_options_invalid');
    }
    if (options.saveAsDraft && path !== '/v2/add') throw new TypeError('qiqi_save_as_draft_invalid');
    const token = getAccessToken();
    if (typeof token !== 'string' || !token.trim()) throw new Error('connection_credential_unavailable');
    const response = await fetchImpl(`${api}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
        ...(path === '/v2/add' ? { 'Ignore-Warn': 'true' } : {}),
        ...(options.saveAsDraft ? { 'Save-As-Draft': 'true' } : {}) },
      body: JSON.stringify({ [path === '/v2/reportdefinition' ? 'params' : 'json']: JSON.stringify(payload) }),
      redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const body = await boundedJson(response);
      throw failure(`qiqi_http_${response.status}`, businessCode(body),
        summarizeErpError(record(body)?.error ?? body, token), response.status);
    }
    const outer = await boundedJson(response);
    if (record(outer)?.error) {
      const error = record(outer)?.error;
      throw failure(denied(error) ? 'qiqi_object_access_denied' : 'qiqi_business_failed',
        businessCode(error), summarizeErpError(error, token));
    }
    const envelope = record(outer)?.[path === '/v2/reportdefinition' ? 'data' : 'json'];
    if (typeof envelope !== 'string') {
      throw failure('qiqi_envelope_invalid', 'unknown', summarizeErpError(outer, token));
    }
    let result: unknown;
    try { result = JSON.parse(envelope); }
    catch { throw failure('qiqi_envelope_invalid', 'unknown', summarizeErpError(outer, token)); }
    if (path === '/v2/reportdefinition' && record(payload)?.outputType === 'excel' && typeof result === 'string') {
      if (!result.startsWith('https://') || result.length > 8192) throw failure('qiqi_envelope_invalid', 'unknown', null);
      return result;
    }
    const parsed = record(result);
    if (!parsed || parsed.type === 'error' || parsed.error
      || (parsed.errors && (!Array.isArray(parsed.errors) || parsed.errors.length))) {
      throw failure('qiqi_business_failed', businessCode(result),
        summarizeErpError(parsed?.error || parsed?.errors || result, token));
    }
    return result;
  }

  async function fetchIdentity(token: string) {
    const response = await fetchImpl(identity, {
      method: 'GET', headers: { Authorization: `Bearer ${token}` },
      redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw failure('qiqi_identity_failed', 'unknown', null, response.status);
    const body = record(await boundedJson(response));
    if (typeof body?.tenant_id !== 'string' || !body.tenant_id.trim()
      || typeof body.tenant_name !== 'string' || !body.tenant_name.trim()) throw new Error('qiqi_identity_invalid');
    return { externalTenantId: body.tenant_id, externalTenantName: body.tenant_name,
      externalUserId: typeof body.user_id === 'string' && body.user_id.trim() ? body.user_id : null,
      externalClusterId: typeof body.cluster_id === 'string' && body.cluster_id.trim() ? body.cluster_id : null };
  }

  let identitySnapshot: { token: string; promise: ReturnType<typeof fetchIdentity> } | undefined;
  async function readIdentity(tokenOverride?: string) {
    const token = tokenOverride ?? getAccessToken();
    if (typeof token !== 'string' || !token.trim()) throw new Error('connection_credential_unavailable');
    if (!reuseIdentity) return fetchIdentity(token);
    if (identitySnapshot?.token === token) return identitySnapshot.promise;
    const snapshot = { token, promise: fetchIdentity(token) };
    identitySnapshot = snapshot;
    try {
      return await snapshot.promise;
    } catch (error) {
      if (identitySnapshot === snapshot) identitySnapshot = undefined;
      throw error;
    }
  }

  async function readTenantIdentity(tokenOverride?: string) {
    const identity = await readIdentity(tokenOverride);
    return { externalTenantId: identity.externalTenantId, externalTenantName: identity.externalTenantName };
  }

  /** 读取租户身份及其 Web 路由标识；仅跳转企企页面时需要 cluster_id。 */
  async function readTenantRoutingIdentity(tokenOverride?: string) {
    const identity = await readIdentity(tokenOverride);
    if (!identity.externalClusterId
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(identity.externalClusterId)
      || identity.externalClusterId.length > 100) throw new Error('qiqi_cluster_identity_invalid');
    return { externalTenantId: identity.externalTenantId, externalTenantName: identity.externalTenantName,
      externalClusterId: identity.externalClusterId };
  }

  async function readUserIdentity(tokenOverride?: string) {
    const identity = await readIdentity(tokenOverride);
    if (!identity.externalUserId) throw new Error('qiqi_user_identity_invalid');
    return identity as typeof identity & { externalUserId: string };
  }

  return { request, readTenantIdentity, readTenantRoutingIdentity, readUserIdentity };
}
