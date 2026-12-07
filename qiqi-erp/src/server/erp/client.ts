import {
  createQiqiErpClient,
  type QiqiErpClient,
} from '@77-zhike/app-sdk/server';
import { ERP_API_ORIGIN, ERP_IDENTITY_URL } from './environment.js';

export type { QiqiErpClient, QiqiErpRequestOptions } from '@77-zhike/app-sdk/server';

export type QiqiLegacyClient = QiqiErpClient & {
  readTenantIdentity: (tokenOverride?: string) => Promise<{
    externalTenantId: string;
    externalTenantName: string;
  }>;
  readTenantRoutingIdentity: (tokenOverride?: string) => Promise<{
    externalTenantId: string;
    externalTenantName: string;
    externalClusterId: string;
  }>;
  readUserIdentity: (tokenOverride?: string) => Promise<{
    externalTenantId: string;
    externalTenantName: string;
    externalUserId: string;
    externalClusterId: string | null;
  }>;
};

type CreateQiqiClientOptions = {
  apiOrigin?: string;
  identityUrl?: string;
  getAccessToken: () => string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  reuseIdentity?: boolean;
};

const MAX_IDENTITY_BYTES = 1024 * 1024;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function identityFailure(message: string, status?: number) {
  return Object.assign(new Error(message), {
    erpCode: 'unknown',
    erpDetails: null,
    ...(status === undefined ? {} : { status }),
  });
}

async function boundedIdentityJson(response: Response): Promise<unknown> {
  const raw = await response.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_IDENTITY_BYTES) {
    throw identityFailure('qiqi_response_too_large');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw identityFailure('qiqi_identity_invalid');
  }
}

/** 创建带 Workspace OIDC `/idps/userinfo` 身份读取能力的 `/erx/api/v1` 客户端。 */
export function createQiqiClient({
  apiOrigin = ERP_API_ORIGIN,
  identityUrl = ERP_IDENTITY_URL,
  getAccessToken,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  reuseIdentity = false,
}: CreateQiqiClientOptions): QiqiLegacyClient {
  const erpClient = createQiqiErpClient({
    apiOrigin,
    getAccessToken,
    fetchImpl,
    timeoutMs,
  });

  async function fetchIdentity(token: string) {
    const response = await fetchImpl(identityUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw identityFailure('qiqi_identity_failed', response.status);
    const body = record(await boundedIdentityJson(response));
    if (
      typeof body?.tenant_id !== 'string' || !body.tenant_id.trim()
      || typeof body?.tenant_name !== 'string' || !body.tenant_name.trim()
    ) {
      throw new Error('qiqi_identity_invalid');
    }
    return {
      externalTenantId: body.tenant_id,
      externalTenantName: body.tenant_name,
      externalUserId: typeof body.user_id === 'string' && body.user_id.trim() ? body.user_id : null,
      externalClusterId: typeof body.cluster_id === 'string' && body.cluster_id.trim() ? body.cluster_id : null,
    };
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

  async function readTenantRoutingIdentity(tokenOverride?: string) {
    const identity = await readIdentity(tokenOverride);
    if (
      !identity.externalClusterId
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(identity.externalClusterId)
      || identity.externalClusterId.length > 100
    ) {
      throw new Error('qiqi_cluster_identity_invalid');
    }
    return {
      externalTenantId: identity.externalTenantId,
      externalTenantName: identity.externalTenantName,
      externalClusterId: identity.externalClusterId,
    };
  }

  async function readUserIdentity(tokenOverride?: string) {
    const identity = await readIdentity(tokenOverride);
    if (!identity.externalUserId) throw new Error('qiqi_user_identity_invalid');
    return identity as typeof identity & { externalUserId: string };
  }

  return Object.freeze({
    ...erpClient,
    readTenantIdentity,
    readTenantRoutingIdentity,
    readUserIdentity,
  });
}
