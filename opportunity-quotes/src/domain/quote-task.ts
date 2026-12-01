import type { QuoteInput } from './quote.js';
/** 工作报价身份仅在当前成员任务内有效，不是正式报价Record身份。 */
export type TaskQuoteRef = { id: string; name: string; mode?: QuoteInput['mode']; updatedAt: string; operationKey?: string; requestHash?: string; /** 关联商机时先写新副本，发布引用后才可见。 */ storageId?: string };
export type QuoteTask = { schemaVersion: 1; scenario: string; opportunityId: string; currency: QuoteInput['currency']; activeId: string; quotes: TaskQuoteRef[]; updatedAt: string };
