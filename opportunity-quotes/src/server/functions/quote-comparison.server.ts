import type { JsonValue } from '@77-zhike/app-sdk';
import { quoteActions } from '../quote-actions-runtime.js';
import { strictObject } from '../quote-store.js';
/** 精确只读入口不访问TaskDraftStore，也不触发taskActivate/taskLeave。 */
export default async function quoteComparison(input: JsonValue): Promise<JsonValue> {
  const args = strictObject(input, ['currentRecordId', 'baselineRecordId', 'sentId']);
  const result = await quoteActions().compare(args as { currentRecordId: string; baselineRecordId: string; sentId?: string });
  return JSON.parse(JSON.stringify(result)) as JsonValue;
}
