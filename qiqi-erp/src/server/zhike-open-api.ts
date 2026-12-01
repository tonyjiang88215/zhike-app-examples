import { ZHIKE_API_TOKEN, ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { ZHIKE_OPEN_API_BASE } from './platform-endpoints.js';

export type DataPage<T> = { items: T[]; nextCursor: string | null };
export type ExternalRecordQuery = {
  fields?: string[];
  filters?: { field: string; operator: 'eq'; value: string | number | boolean | null }[];
  sorts?: { field: string; direction: 'asc' | 'desc' }[];
  limit?: number; cursor?: string;
};
export type ExternalRecordPage = DataPage<{
  recordId: string; displayLabel: string; revision: number; values: Record<string, unknown>;
}> & {
  sourceId: string; schemaHash: string; dataRevision: number;
  fields: { fieldSlug: string; label: string; valueType: string; currency: string | null;
    filterOperators: 'eq'[]; sortable: boolean }[];
};
export type LinkSetDefinition = {
  key: string; name: string;
  localType: { kind: 'member' } | { kind: 'team' } | { kind: 'record'; objectSlug: string };
  externalSystemKey: string; environmentKey: string; externalTenantId: string; externalType: string;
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
export type LinkLookup = { localId: string; externalId?: never } | { externalId: string; localId?: never };
export type WorkspaceMember = {
  id: string;
  displayName: string;
  status: 'active' | 'suspended';
  mobile: string | null;
  primaryEmailAddress: string | null;
};
export type WorkspaceTeam = { id: string; name: string; parentId: string | null; status: 'active' | 'suspended' };
export type WorkspaceRecord = {
  objectSlug?: string;
  recordId: string;
  displayLabel: string;
  revision?: number;
  values: Record<string, unknown>;
};

export class OpenApiDataError extends Error {
  constructor(readonly status: number, readonly code: string, readonly requestId: string | null) {
    super(code); this.name = 'OpenApiDataError';
  }
}

function id(value: string) {
  if (!value || value === '.' || value === '..') throw new TypeError('resource_id_invalid');
  return encodeURIComponent(value);
}

function search(query: object = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return params.size ? `?${params}` : '';
}

async function request<T>(path: string, options: RequestInit = {}, personalRead = false): Promise<T> {
  // 业务记录始终优先使用 Host 提供的当前成员凭据；安装关联/配置保留机器 owner。
  const token = personalRead && ZHIKE_CURRENT_USER_TOKEN
    ? ZHIKE_CURRENT_USER_TOKEN : ZHIKE_API_TOKEN;
  const response = await fetch(ZHIKE_OPEN_API_BASE + path, {
    ...options,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string; requestId?: string } | null;
    throw new OpenApiDataError(response.status, body?.code ?? 'open_api_request_failed',
      body?.requestId ?? response.headers.get('x-request-id'));
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** 正式只读业务事实 API；返回值由消费方按记录身份和公开 DTO 校验。 */
export const queryBusinessTruth = (input: { records: { objectSlug: 'accounts' | 'opportunities'; recordId: string }[]; factLimit: number }) =>
  request<unknown>('/business-truth/query', { method: 'POST', body: JSON.stringify({ ...input,
    include: ['businessFacts', 'currentState', 'ongoingStates', 'contactDynamics'] }) }, true);
export const queryBusinessTruthEvidence = (input: { items: { record: { objectSlug: 'accounts' | 'opportunities'; recordId: string }; evidenceRef: string }[] }) =>
  request<unknown>('/business-truth/evidence/query', { method: 'POST', body: JSON.stringify(input) }, true);

function writeHeaders(options?: { expectedRevision?: number; idempotencyKey?: string }) {
  return {
    ...(options?.expectedRevision === undefined ? {} : { 'if-match': `"${options.expectedRevision}"` }),
    ...(options?.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
  };
}

const setPath = (setId: string) => `/link-sets/${id(setId)}`;
export const listLinkSets = (query: LinkSetQuery = {}) => request<DataPage<LinkSet>>('/link-sets' + search(query));
export const getLinkSet = (setId: string) => request<LinkSet>(setPath(setId));
export const createLinkSet = (input: LinkSetDefinition, options?: { idempotencyKey?: string }) =>
  request<LinkSet>('/link-sets', { method: 'POST', headers: writeHeaders(options), body: JSON.stringify(input) });
export const listLinks = (setId: string, query: { limit?: number; cursor?: string } = {}) =>
  request<DataPage<Link>>(`${setPath(setId)}/links${search(query)}`);
export const getLink = (setId: string, linkId: string) => request<Link>(`${setPath(setId)}/links/${id(linkId)}`);
export const lookupLink = (setId: string, query: LinkLookup) => request<Link>(`${setPath(setId)}/lookup${search(query)}`);
export const createLink = (setId: string, input: { localId: string; externalId: string }, options?: { idempotencyKey?: string }) =>
  request<Link>(`${setPath(setId)}/links`, { method: 'POST', headers: writeHeaders(options), body: JSON.stringify(input) });
export const updateLink = (setId: string, linkId: string, input: { localId: string; externalId: string }, options: { expectedRevision: number }) =>
  request<Link>(`${setPath(setId)}/links/${id(linkId)}`, { method: 'PATCH', headers: writeHeaders(options), body: JSON.stringify(input) });
export const deleteLink = (setId: string, linkId: string, options: { expectedRevision: number }) =>
  request<void>(`${setPath(setId)}/links/${id(linkId)}`, { method: 'DELETE', headers: writeHeaders(options) });
export const listMembers = (query: {
  limit?: number; cursor?: string; name?: string; mobile?: string;
  primaryEmailAddress?: string; status?: string;
} = {}) =>
  request<DataPage<WorkspaceMember>>('/members' + search(query));
export const getMember = (memberId: string) => request<WorkspaceMember>(`/members/${id(memberId)}`);
export const listTeams = (query: { limit?: number; cursor?: string; name?: string; status?: string } = {}) =>
  request<DataPage<WorkspaceTeam>>('/teams' + search(query));
export const getTeam = (teamId: string) => request<WorkspaceTeam>(`/teams/${id(teamId)}`);
export const listRecords = (objectSlug: string, query: { limit?: number; cursor?: string } = {}) =>
  request<DataPage<WorkspaceRecord>>(`/objects/${id(objectSlug)}/records${search(query)}`);
export const queryRecords = (objectSlug: string, input: {
  filter?: { $and: Array<{ field: string; operator: string; value?: unknown }> };
  sorts?: Array<{ field: string; direction: 'asc' | 'desc' }>;
  limit?: number;
  cursor?: string;
}) => request<DataPage<WorkspaceRecord>>(`/objects/${id(objectSlug)}/records/query`, {
  method: 'POST', body: JSON.stringify(input),
}, true);
export const getRecord = (objectSlug: string, recordId: string) =>
  request<WorkspaceRecord>(`/objects/${id(objectSlug)}/records/${id(recordId)}`, {}, true);
export type WorkspaceNote = { id: { noteId: string }; title: string; content: string; createdAt: string; relatedRecords: { objectSlug: string; recordId: string }[] };
/** 消费既有公开 Note Create/Get；复盘流程仅追加，不修改或删除历史。 */
export const createNote = (input: { title: string; content: string; relatedRecords: { objectSlug: string; recordId: string }[] }, options: { idempotencyKey: string }) =>
  request<WorkspaceNote>('/notes', { method: 'POST', headers: writeHeaders(options), body: JSON.stringify(input) });
export const getNote = (noteId: string) => request<WorkspaceNote>(`/notes/${id(noteId)}`);
/** 当前安装凭据下的外部正式记录；不接受调用方指定用户或租户。 */
export const queryExternalRecords = (sourceId: string, input: ExternalRecordQuery = {}) =>
  request<ExternalRecordPage>(`/external-data/sources/${id(sourceId)}/records/query`, {
    method: 'POST', body: JSON.stringify(input),
  });
export type ExternalImportSchema = { sourceId: string; schemaRevision: number; uniqueFieldIdentity: string; fields: { fieldIdentity: string; fieldKey: string; label: string; dataType: string; required: boolean; currency?: string | null }[] };
export type ExternalImportResult = { batchId: string; sourceId: string; status: 'published' | 'failed'; publishedDataRevision: number | null; problemRowCount: number; unmatchedRowCount: number; errorCode: string | null };
/** 仅写入管理员已绑定本 Client 的来源；使用平台批量发布与正文幂等合同。 */
export const getExternalImportSchema = (sourceId: string) => request<ExternalImportSchema>(`/external-data/sources/${id(sourceId)}`);
export const submitExternalBatch = (sourceId: string, input: { idempotencyKey: string; expectedSchemaRevision: number; rows: Record<string, string | number | boolean | null>[] }) =>
  request<ExternalImportResult>(`/external-data/sources/${id(sourceId)}/batches`, { method: 'POST', body: JSON.stringify(input) });

/** 消费既有公开对象目录和字段合同，不创建或调整对象。 */
export type ObjectSchema = { object: { objectSlug: string; origin: string }; fields: {
  fieldSlug: string; recordReadable: boolean; valueType: string; recordFilterOperators?: string[];
  label?: string;
  relation?: { cardinality: 'one' | 'many'; targetObjectSlug: string } | null;
  options?: { value: string; label: string }[];
}[] };
export const listObjects = () => request<{ items: { objectSlug: string; origin: string }[] }>('/objects');
export const getObjectSchema = (objectSlug: string) => request<ObjectSchema>(`/objects/${id(objectSlug)}`);

/** 当前成员生成私有报告；禁止机器Token fallback，不修改任何CRM/ERP业务对象。 */
export const createHtmlReportDocument=(document:unknown)=>{
 if(!ZHIKE_CURRENT_USER_TOKEN)throw new Error('report_current_user_required');
 return request<{artifactId:string;title:string;summary:string;created:boolean}>('/documents/html-reports',{method:'POST',body:JSON.stringify(document)},true);
};
