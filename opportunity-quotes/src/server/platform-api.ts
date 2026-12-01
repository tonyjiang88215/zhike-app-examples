import { ZHIKE_API_TOKEN, ZHIKE_CURRENT_USER_TOKEN } from '@77-zhike/app-sdk/server';
import { budgets } from '../domain/quote.js';

const origin = 'https://api-clm.77hub.com/v1';
export class PlatformError extends Error {
  constructor(public readonly status: number, public readonly code: string, publicMessage?: string) {
    super(publicMessage ?? `平台请求未完成（${code}），请检查安装权限或稍后重试。`);
  }
}
import { PlatformPayloadTooLargeError } from '../domain/catalog-records.js';
async function boundedText(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('平台返回空内容。');
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      length += part.value.byteLength;
      if (length > limit) throw new PlatformPayloadTooLargeError('本页资料较长，请减少本页项目。');
      chunks.push(part.value);
    }
  } finally { await reader.cancel(); reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
async function responseError(response: Response): Promise<never> {
  const body = await boundedText(response, 4096).then(text => JSON.parse(text)).catch(() => ({}));
  const code = typeof body.code === 'string' && /^[a-z_]{1,100}$/.test(body.code) ? body.code : 'request_failed';
  const message = response.status === 422 && code === 'invalid_request' && typeof body.message === 'string' && body.message.length <= 500
    ? body.message : undefined;
  throw new PlatformError(response.status, code, message);
}
function tokenHeaders(personal = false): Record<string, string> {
  const token = personal ? ZHIKE_CURRENT_USER_TOKEN : ZHIKE_API_TOKEN;
  if (typeof token !== 'string' || !token) throw new Error(personal ? '读取或维护业务资料需要当前用户授权，请管理员核对 App 的 User scopes 后重新打开。' : '报价服务暂时无法连接，请稍后重试。');
  return { authorization: `Bearer ${token}` };
}

async function request<T>(path: string, method = 'GET', body?: unknown, operationKey?: string, personal = false): Promise<T> {
  const headers = tokenHeaders(personal);
  if (operationKey) headers['idempotency-key'] = operationKey;
  const upload = body instanceof FormData;
  if (body !== undefined && !upload) headers['content-type'] = 'application/json';
  const response = await fetch(origin + path, { method, headers, redirect: 'manual', signal: AbortSignal.timeout(25000),
    ...(body === undefined ? {} : { body: upload ? body : JSON.stringify(body) }) });
  if (!response.ok) return responseError(response);
  return JSON.parse(await boundedText(response, budgets.functionBytes)) as T;
}
/** 目录变更始终使用当前真实成员，不回落到安装凭据。 */
export const personalPlatformApi = { request<T>(path: string, method = 'GET', body?: unknown, key?: string) { return request<T>(path, method, body, key, true); }, download: (path: string) => download(path, true) };
/** 只作界面准备提示；实际Scope、成员与对象权限仍由平台逐次校验。 */
export function currentUserAuthorizationAvailable(): boolean { return typeof ZHIKE_CURRENT_USER_TOKEN === 'string' && !!ZHIKE_CURRENT_USER_TOKEN; }

/** App 自有适配层；身份与安装凭据均由 SDK 提供，不接收客户端 Token。 */
export const platformApi = { request, download };
async function download(path: string, personal = false): Promise<string> {
    const signal = AbortSignal.timeout(25000);
    const response = await fetch(origin + path, { headers: tokenHeaders(personal), redirect: 'manual', signal });
    if (response.status !== 302) return responseError(response);
    const location = response.headers.get('location');
    if (!location) throw new Error('快照下载地址缺失。');
    const url = new URL(location);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('快照下载地址不合法。');
    // 签名地址只在服务端使用；跨域下载不携带安装 Token，也不跟随二次重定向。
    const file = await fetch(url.href, { redirect: 'manual', credentials: 'omit', signal });
    if (!file.ok) throw new Error('快照附件下载失败，请重试。');
    return boundedText(file, budgets.snapshotBytes);
}
