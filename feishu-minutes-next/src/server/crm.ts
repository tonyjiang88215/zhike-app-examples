import { ZHIKE_API_TOKEN, ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';

export type Target = { object: 'accounts' | 'opportunities'; recordId: string };
type RecordView = { objectSlug: string; recordId: string; displayLabel: string; values: Record<string, unknown> };
export const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
// Open API 回执保留 7 天，应用在此前停止重试结果未知的写入。
export const idempotentWriteRetryWindowMs = 6 * 24 * 60 * 60 * 1000;
// 这是上传请求自身的超时，平台仍可提前结束整次 App 调用。
const attachmentUploadTimeoutMs = 5 * 60_000;

export async function hash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function request<T>(path: string, body?: object, key?: string): Promise<T> {
  if (!ZHIKE_CURRENT_USER_TOKEN) throw new Error('personal_authorization_required');
  return requestWithToken<T>(ZHIKE_CURRENT_USER_TOKEN, path, body, key);
}

export async function installationRequest<T>(path: string, body?: object, key?: string): Promise<T> {
  if (!ZHIKE_API_TOKEN) throw new Error('installation_authorization_required');
  return requestWithToken<T>(ZHIKE_API_TOKEN, path, body, key);
}

async function requestWithToken<T>(token: string, path: string, body?: object, key?: string): Promise<T> {
  const isAttachmentUpload = body instanceof FormData;
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body && !isAttachmentUpload) headers['content-type'] = 'application/json';
  if (key) headers['idempotency-key'] = key;
  const response = await fetch(`https://api-clm.77hub.com/v1${path}`, {
    method: body ? 'POST' : 'GET', headers, redirect: 'manual',
    signal: AbortSignal.timeout(isAttachmentUpload ? attachmentUploadTimeoutMs : 10_000),
    body: isAttachmentUpload ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const failure: { error?: { code?: unknown; message?: unknown }; code?: unknown; message?: unknown } = await response.json().catch(() => ({}));
    const remoteCode = failure.error?.code ?? failure.code;
    const safeCode = typeof remoteCode === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(remoteCode) ? remoteCode : null;
    const validation = failure.error?.message ?? failure.message;
    console.warn('飞书会议 CRM 请求失败', {
      status: response.status,
      resource: path.startsWith('/activities') ? 'activity' : path.includes('/files') ? 'attachment' : 'record',
      code: safeCode,
      validation: validation === '缺少 Request Body' ? 'missing_body'
        : validation === '请求参数不合法' ? 'invalid_input' : validation === '业务活动写入请求不合法' ? 'invalid_activity' : undefined,
    });
    throw Object.assign(new Error(response.status === 409 ? 'archive_conflict' : 'crm_request_failed'), {
      status: response.status, remoteCode: safeCode,
    });
  }
  return response.json() as Promise<T>;
}

async function loadRecord(object: Target['object'], recordId: string, send: typeof request) {
  if (typeof recordId !== 'string' || !idPattern.test(recordId)) throw new Error('invalid_target');
  if (object !== 'accounts' && object !== 'opportunities') throw new Error('invalid_target');
  const record = await send<RecordView>(`/objects/${object}/records/${recordId}`);
  if (record.objectSlug !== object || record.recordId !== recordId) throw new Error('invalid_target');
  return record;
}

export function dateTime(value: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)) {
    throw new Error('invalid_meeting_time');
  }
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}+08:00`);
  if (!Number.isFinite(date.getTime())) throw new Error('invalid_meeting_time');
  return date.toISOString();
}

export async function loadTarget({ object, recordId }: Target, send = request) {
  const target = await loadRecord(object, recordId, send);
  const accountId = object === 'accounts' ? recordId : target.values.account_id;
  if (typeof accountId !== 'string') throw new Error('missing_account');
  const account = object === 'accounts' ? target : await loadRecord('accounts', accountId, send);
  return { target, account };
}
