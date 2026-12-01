import { useState } from 'react';
import type { QuoteSuggestion } from '../../domain/assistant.js';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { evidenceText, reviewAttention } from '../quoteReview.js';

/** 把明确问题集中在正文之后，原始来源留在生成依据，不重复铺开通过记录。 */
export function QuoteReviewAttention({ patch, input, catalog, stale }: { patch: QuoteSuggestion; input: QuoteInput; catalog: QuoteCatalog; stale: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (stale) return <p className="quote-review-expired" role="alert">需求或目录已变化，请在对话中重新生成报价。</p>;
  const items = reviewAttention(patch), readable = evidenceText(input, catalog);
  if (!items.length) return null;
  return <section className="quote-review-attention" aria-label="需要你确认"><h3>需要你确认</h3><ul>{(expanded ? items : items.slice(0, 3)).map((item, index) => <li key={index}>{item.label && <strong>{readable(item.label)}{item.status === 'conflict' ? ' · 存在冲突' : ''}</strong>}<p>{readable(item.detail)}</p></li>)}</ul>{items.length > 3 && <button type="button" className="quiet" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '收起其他问题' : `还有 ${items.length - 3} 项待确认`}</button>}</section>;
}
