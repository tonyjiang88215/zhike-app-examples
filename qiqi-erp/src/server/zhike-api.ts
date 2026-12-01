import { ZHIKE_API_TOKEN } from '@77-zhike/app-sdk/server';
import { ZHIKE_OPEN_API_BASE } from './platform-endpoints.js';

export type LocalLinkType = { kind: 'member' } | { kind: 'team' }
  | { kind: 'record'; objectSlug: string };
export type LinkSetDefinition = {
  key: string; name: string; localType: LocalLinkType; externalSystemKey: string;
  environmentKey: string; externalTenantId: string; externalType: string;
};
export type LinkSet = LinkSetDefinition & {
  id: string; ownerKind: 'app' | 'api_client'; ownerRefId: string; ownerClientId: string;
  status: 'active' | 'suspended'; revision: number; createdAt: string; updatedAt: string;
};
export type Link = {
  id: string; setId: string; localId: string; externalId: string; revision: number;
  createdAt: string; updatedAt: string;
};
export type LinkSetQuery = {
  owner?: 'owned' | 'shared'; key?: string; localType?: 'member' | 'team' | 'record';
  objectSlug?: string; externalSystemKey?: string; environmentKey?: string;
  externalTenantId?: string; externalType?: string; limit?: number; cursor?: string;
};
export type LinkLookup = { localId: string } | { externalId: string };
type WriteOptions = { idempotencyKey?: string };

export class OpenApiDataError extends Error {
  constructor(readonly status: number, readonly code: string, readonly requestId: string | null,
    readonly existingWebhookId: string | null = null) {
    super(code); this.name = 'OpenApiDataError';
  }
}

function safeExistingWebhookId(value: unknown) {
  const details = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
  const id = details?.existingWebhookId;
  return typeof id === 'string' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id) ? id : null;
}

function resourceId(value: string) {
  if (!value || value === '.' || value === '..') throw new TypeError('resource_id_invalid');
  return encodeURIComponent(value);
}

export async function zhike(path: string, options: RequestInit = {}) {
  const response = await fetch(ZHIKE_OPEN_API_BASE + path, { ...options,
    headers: { Authorization: `Bearer ${ZHIKE_API_TOKEN}`, 'Content-Type': 'application/json', ...options.headers },
    redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as {
      code?: string; requestId?: string; details?: unknown;
    } | null;
    throw new OpenApiDataError(response.status, failure?.code ?? 'open_api_request_failed',
      failure?.requestId ?? response.headers.get('x-request-id'), safeExistingWebhookId(failure?.details));
  }
  return response.status === 204 ? null : response.json();
}

function queryString(query: Record<string, unknown>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) search.set(key, String(value));
  }
  return search.size ? `?${search}` : '';
}

export const listLinkSets = (query: LinkSetQuery = {}) =>
  zhike('/link-sets' + queryString(query)) as Promise<{ items: LinkSet[]; nextCursor: string | null }>;
export const createLinkSet = (input: LinkSetDefinition, options: WriteOptions = {}) =>
  zhike('/link-sets', { method: 'POST', headers: options.idempotencyKey
    ? { 'Idempotency-Key': options.idempotencyKey } : {}, body: JSON.stringify(input) }) as Promise<LinkSet>;
export const lookupLink = (setId: string, query: LinkLookup) =>
  zhike(`/link-sets/${resourceId(setId)}/lookup` + queryString(query)) as Promise<Link>;
export const createLink = (setId: string, input: { localId: string; externalId: string }, options: WriteOptions = {}) =>
  zhike(`/link-sets/${resourceId(setId)}/links`, { method: 'POST', headers: options.idempotencyKey
    ? { 'Idempotency-Key': options.idempotencyKey } : {}, body: JSON.stringify(input) }) as Promise<Link>;
