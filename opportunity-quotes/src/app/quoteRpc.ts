import type { JsonValue } from '@77-zhike/app-sdk';
import quoteStorage from '../server/functions/quote-storage.server';

let draftWrites: Promise<unknown> = Promise.resolve();
/** 同一App Runtime中的正文与修订写入共用顺序，避免元数据写回旧正文；不提供跨页签CAS。 */
export function quoteRpc<T>(action: string, payload?: unknown): Promise<T> {
  const invoke = () => invokeQuoteRpc<T>(action, payload);
  if (!['draftPut', 'revisionPut', 'revisionAdopt', 'revisionDismiss'].includes(action)) return invoke();
  const result = draftWrites.catch(() => {}).then(invoke);
  draftWrites = result;
  return result;
}
async function invokeQuoteRpc<T>(action: string, payload?: unknown): Promise<T> {
  const result = await quoteStorage({ action, ...(payload === undefined ? {} : { payload }) } as JsonValue);
  if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.quoteError === 'string') throw new Error(result.quoteError);
  return result as unknown as T;
}
export function quoteErrorMessage(error: unknown): string {
  const value = error instanceof Error ? error.message : '操作未完成，请重试。';
  if (value.includes('runtime_server_function_unavailable') || value.includes('current_user_unavailable')) return '报价服务暂时无法连接，请稍后重试。';
  if (value.includes('admin_required') || value.includes('workspace_admin')) return '启用报价与维护目录需要工作区管理员操作。';
  return value;
}
