import type { QuoteSnapshot } from './quote.js';

/** 列表仅返回摘要，金额为整数分；未完成版本不开放读取。 */
export interface QuoteVersion {
  recordId: string;
  title: string;
  currency: 'CNY' | 'USD';
  totalCents: string;
  /** 保存请求的固定 ISO 时间用于展示；平台审计时间以服务器记录为准。 */
  savedAt: string;
  /** 普通 Text 弱引用；空字符串表示未关联，不产生 CRM 关系约束。 */
  opportunityId: string;
  opportunityName: string;
  state: 'pending' | 'ready';
}
export interface VersionPage { items: QuoteVersion[]; nextCursor: string | null }
export interface LoadedQuote { version: QuoteVersion; snapshot: QuoteSnapshot }
/** 旧版继续使用原记录分区；不遍历版本链猜测或合并已有聊天。 */
export function quoteConversationScenario(quote: LoadedQuote): string {
  return quote.snapshot.conversationScenario ?? `quote:${quote.version.recordId}`;
}
export interface OpportunityChoice { recordId: string; displayLabel: string }
