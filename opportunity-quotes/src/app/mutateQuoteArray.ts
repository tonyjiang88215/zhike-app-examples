import type { ArrayOperationResult } from '@77-zhike/app-sdk/forms';

/** 旧结构版本已被 Host 零变更拒绝，SDK 同时刷新快照；最多再尝试一次。未知结果不重试。 */
export async function mutateQuoteArray(operation: () => Promise<ArrayOperationResult>): Promise<ArrayOperationResult> {
  const result = await operation();
  return !result.ok && result.code === 'stale_structure' ? operation() : result;
}
