import { getWorkspaceConnection } from '@77-zhike/app-sdk/server';
import { createDirectory } from './directory.js';

/** 每次执行从平台取得当前 Connection；不缓存到全局、KV 或前端。 */
export function runtimeDirectory() {
  return createDirectory({ getToken: () => getWorkspaceConnection().value });
}
