import { quoteTextReview, type QuoteTextPart } from '../quoteTextDifference.js';
/** SDK公开span承载修订标记；长段落改写分开两侧，避免交错阅读。 */
export function QuoteChangeText({ label, before, after, numeric = false }: { label?: string; before: string; after: string; numeric?: boolean }) {
  if (numeric) return <div className="quote-change-text">{label && <span className="quote-change-label">{label}</span>}<p className="quote-number-change"><span className="quote-diff-remove" aria-label={`原值 ${before}`}>{before}</span><span aria-hidden="true">→</span><span className="quote-diff-add" aria-label={`建议值 ${after}`}>{after}</span></p></div>;
  const { layout, parts } = quoteTextReview(before, after);
  const long = before.length + after.length > 1200;
  const inline = (compact: boolean) => <p className="quote-change-proposed">{parts.map(part => compact && part.text.length > 180 ? { ...part, text: `${part.text.slice(0, 80)}…${part.text.slice(-80)}` } : part).map(renderPart)}{!after && <span className="quote-change-label">（删除本段）</span>}</p>;
  const difference = layout === 'stacked' ? <QuoteChangeSides parts={parts}/> : inline(false);
  return <div className="quote-change-text">
    {label && <span className="quote-change-label">{label}</span>}
    {long ? <>{layout === 'stacked' ? <QuoteChangeSides parts={parts} summary/> : inline(true)}<details><summary>展开完整{layout === 'stacked' ? '对比' : '文字变化'}</summary>{difference}</details></> : difference}
  </div>;
}

function QuoteChangeSides({ parts, summary = false }: { parts: QuoteTextPart[]; summary?: boolean }) {
  return <div className="quote-change-stacked">{(['before', 'after'] as const).map(side => {
    const visible = parts.filter(part => part.kind !== (side === 'before' ? 'add' : 'remove'));
    const value = visible.map(part => part.text).join('');
    return <div key={side} className={`quote-change-side is-${side}`}><span className="quote-change-label">{side === 'before' ? '修改前' : '修改后'}{summary && ' · 摘要'}</span><p className="quote-change-proposed">{summary ? `${value.slice(0, 160)}${value.length > 160 ? '…' : ''}` : visible.map(renderPart)}</p></div>;
  })}</div>;
}

function renderPart(part: QuoteTextPart, index: number) {
  return <span key={index} className={`quote-diff-${part.kind}`} role={part.kind === 'remove' ? 'deletion' : part.kind === 'add' ? 'insertion' : undefined}>{part.text}</span>;
}
