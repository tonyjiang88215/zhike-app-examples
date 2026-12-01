import { validateQuote, type QuoteInput } from '../domain/quote.js';
import type { DocumentContext } from '../domain/document.js';
import type { LoadedQuote } from '../domain/storage.js';

/** 只判断编辑状态和替换提示；正式读取/保存仍由服务端重新授权。 */
export function matchesSavedQuote(input: QuoteInput, loaded: LoadedQuote | null, context: { opportunityId: string; opportunityName: string; documentContext: DocumentContext | null }): boolean {
  if (!loaded) return false;
  try {
    return JSON.stringify(validateQuote(input)) === JSON.stringify(loaded.snapshot.input)
      && context.opportunityId === loaded.version.opportunityId
      && context.opportunityName === loaded.version.opportunityName
      && JSON.stringify(context.documentContext) === JSON.stringify(loaded.snapshot.document?.context ?? null);
  } catch { return false; }
}
