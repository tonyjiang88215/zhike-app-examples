import { ERP_IDENTITY_ISSUER } from './environment.js';

const MAX_RESPONSE_BYTES = 128 * 1024;

type ExchangeDependencies = {
  fetchImpl?: typeof fetch;
  issuer?: string;
  timeoutMs?: number;
};

function failure(code: string, status?: number) {
  return Object.assign(new Error(code), { code, ...(status === undefined ? {} : { status }) });
}

function endpoint(issuer: string, resource: 'user-token' | 'user-code') {
  let parsed: URL;
  try { parsed = new URL(issuer); } catch { throw failure('qiqi_personal_token_endpoint_invalid'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw failure('qiqi_personal_token_endpoint_invalid');
  }
  return `${parsed.toString().replace(/\/$/, '')}/admin/${resource}`;
}

/** 使用 Workspace OIDC 管理员身份换取当前映射人员的短期企企 access token。 */
export async function exchangeQiqiPersonalToken(input: {
  workspaceIdToken: string;
  externalUserId: string;
}, dependencies: ExchangeDependencies = {}): Promise<{ accessToken: string; expiresIn: number | null }> {
  const { workspaceIdToken, externalUserId } = input;
  if (typeof workspaceIdToken !== 'string' || !workspaceIdToken.trim()) {
    throw failure('qiqi_workspace_id_token_unavailable');
  }
  if (typeof externalUserId !== 'string' || !externalUserId.trim()) {
    throw failure('qiqi_personal_identity_invalid');
  }
  const timeoutMs = dependencies.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw failure('qiqi_timeout_invalid');
  }
  const tokenEndpoint = endpoint(dependencies.issuer ?? ERP_IDENTITY_ISSUER, 'user-token');
  let response: Response;
  try {
    response = await (dependencies.fetchImpl ?? fetch)(tokenEndpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${workspaceIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId: externalUserId }),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : undefined;
    throw failure(name === 'AbortError' || name === 'TimeoutError' ? 'qiqi_timeout' : 'qiqi_transport_error');
  }
  if (!response.ok) {
    const code = response.status === 400 ? 'qiqi_personal_token_request_invalid'
      : response.status === 401 ? 'qiqi_workspace_admin_session_invalid'
        : response.status === 403 ? 'qiqi_personal_token_exchange_forbidden'
          : response.status === 404 ? 'qiqi_personal_identity_not_found'
            : response.status >= 500 ? 'qiqi_personal_token_exchange_unavailable'
              : 'qiqi_personal_token_exchange_failed';
    throw failure(code, response.status);
  }
  const body = await response.text();
  if (body.length > MAX_RESPONSE_BYTES) throw failure('qiqi_personal_token_response_invalid');
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { throw failure('qiqi_personal_token_response_invalid'); }
  const record = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown> : {};
  const accessToken = record.access_token;
  if (typeof accessToken !== 'string' || !accessToken.trim() || accessToken.length > 65_536) {
    throw failure('qiqi_personal_token_response_invalid');
  }
  const expiresIn = record.expires_in;
  if (expiresIn !== undefined
    && (!Number.isSafeInteger(expiresIn) || (expiresIn as number) <= 0)) {
    throw failure('qiqi_personal_token_response_invalid');
  }
  return { accessToken, expiresIn: typeof expiresIn === 'number' ? expiresIn : null };
}

/** 使用 Workspace OIDC 管理员身份，为当前映射人员换取一次性企企免登录 code。 */
export async function exchangeQiqiUserCode(input: {
  workspaceIdToken: string;
  externalUserId: string;
}, dependencies: ExchangeDependencies = {}): Promise<{ code: string }> {
  const { workspaceIdToken, externalUserId } = input;
  if (typeof workspaceIdToken !== 'string' || !workspaceIdToken.trim()) {
    throw failure('qiqi_workspace_id_token_unavailable');
  }
  if (typeof externalUserId !== 'string' || !externalUserId.trim()) {
    throw failure('qiqi_personal_identity_invalid');
  }
  const timeoutMs = dependencies.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw failure('qiqi_timeout_invalid');
  }
  const codeEndpoint = endpoint(dependencies.issuer ?? ERP_IDENTITY_ISSUER, 'user-code');
  let response: Response;
  try {
    response = await (dependencies.fetchImpl ?? fetch)(codeEndpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${workspaceIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId: externalUserId }),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : undefined;
    throw failure(name === 'AbortError' || name === 'TimeoutError' ? 'qiqi_timeout' : 'qiqi_transport_error');
  }
  if (!response.ok) {
    const code = response.status === 400 ? 'qiqi_user_code_request_invalid'
      : response.status === 401 ? 'qiqi_workspace_admin_session_invalid'
        : response.status === 403 ? 'qiqi_user_code_exchange_forbidden'
          : response.status === 404 ? 'qiqi_user_code_identity_not_found'
            : response.status >= 500 ? 'qiqi_user_code_exchange_unavailable'
              : 'qiqi_user_code_exchange_failed';
    throw failure(code, response.status);
  }
  const body = await response.text();
  if (body.length > MAX_RESPONSE_BYTES) throw failure('qiqi_user_code_response_invalid');
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { throw failure('qiqi_user_code_response_invalid'); }
  const code = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>).code : undefined;
  if (typeof code !== 'string' || !code.trim() || code.length > 8_192) {
    throw failure('qiqi_user_code_response_invalid');
  }
  return { code };
}
