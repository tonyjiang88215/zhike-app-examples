import type { QuoteSuggestion } from '../../domain/assistant.js';
import type { QuoteInput } from '../../domain/quote.js';
import type { QuoteCatalog } from '../../domain/catalog.js';
import { evidenceText } from '../quoteReview.js';

/** 单一只读入口，需求、目录与检查平级展示，不把局部通过记录当作整单审核。 */
export function QuoteProposalEvidence({ patch, input, catalog, stale, changing, expanded = false }: { patch: QuoteSuggestion; input: QuoteInput; catalog: QuoteCatalog; stale: boolean; changing: boolean; expanded?: boolean }) {
  if (!patch.facts?.length && !patch.matches?.length && !patch.checks?.length) return null;
  const readable = evidenceText(input, catalog);
  return <details className="quote-evidence" open={expanded}><summary>生成依据</summary><div className="quote-evidence-body">
    {stale ? <p role="status">以下是历史依据，需求或目录已变化，需重新生成。</p> : changing ? <p className="muted">以下检查基于调整前的报价，采用后需重新检查。</p> : null}
    {!!patch.facts?.length && <section aria-label="需求来源"><h3>需求来源</h3>{patch.facts.map((fact, index) => <article key={index}><p>{readable(fact.text)}</p><blockquote>{readable(fact.source)}</blockquote></article>)}</section>}
    {!!patch.matches?.length && <section aria-label="目录匹配"><h3>目录匹配</h3>{patch.matches.map((match, index) => {
      const item = catalog.items.find(item => item.line.id === match.catalogItemId);
      return <article key={index}><h4>{item?.line.name ?? '目录条目已变化'}</h4>{item && <p className="quote-evidence-price">{new Intl.NumberFormat('zh-CN', { style: 'currency', currency: item.currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(item.line.price))} / {item.line.unit}{item.line.kind === 'monthly' ? ' / 月' : ''}</p>}<p>{readable(match.reason)}</p><blockquote>{readable(match.source)}</blockquote>{item && <dl><div><dt>目录标准范围</dt><dd>{item.line.description || '目录未提供，需确认'}</dd></div><div><dt>计价</dt><dd>{item.line.kind === 'monthly' ? '月费' : item.line.kind === 'tier' ? '档价' : '一次性费用'}{item.line.tier && `；起订 ${item.line.tier.minimum}，门槛 ${item.line.tier.threshold}，超出单价 ${item.line.tier.abovePrice}`}</dd></div></dl>}{match.uncertainty && <p>待确认：{readable(match.uncertainty)}</p>}</article>;
    })}</section>}
    {!!patch.checks?.length && <section aria-label="检查记录"><h3>检查记录</h3><p className="muted">仅覆盖本轮列出的项目，不代表整份报价已审核。</p>{patch.checks.map((check, index) => <article key={index}><div className="quote-evidence-check"><h4>{readable(check.label)}</h4><span>{({ pass: '有依据', pending: '待确认', conflict: '存在冲突' })[check.status]}</span></div><p>{readable(check.detail)}</p><blockquote>{readable(check.source)}</blockquote></article>)}</section>}
  </div></details>;
}
