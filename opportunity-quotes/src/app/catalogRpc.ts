import type { JsonValue } from '@77-zhike/app-sdk';
import catalogStorage from '../server/functions/catalog-storage.server';
export async function catalogRpc<T>(action: string, payload?: unknown, fullText = false): Promise<T> {
  const result = await catalogStorage(JSON.parse(JSON.stringify({ action, ...(!fullText && action !== 'fieldText' && !['selectIds', 'selectTemplate'].includes(action) ? { presentation: 'preview' } : {}), ...(payload === undefined ? {} : { payload }) })) as JsonValue);
  if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.catalogError === 'string') throw new Error(result.catalogError);
  return result as unknown as T;
}
export function catalogError(error: unknown): string {
  const message = error instanceof Error ? error.message : '目录暂时无法读取，请重试。';
  if (/admin_required|workspace_admin/.test(message)) return '维护目录需要工作区管理员操作。销售可继续使用已启用的目录。';
  if (/insufficient_scope|execution_mode_not_supported/.test(message)) return '当前安装尚未获得目录所需的用户权限，请管理员核对 User scopes。';
  return message;
}
