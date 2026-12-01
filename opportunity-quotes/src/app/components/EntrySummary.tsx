import { formatMoney, type QuoteInput, type QuoteSnapshot } from '../../domain/quote.js';

export function EntrySummary({ input, pricing }: { input: QuoteInput; pricing?: QuoteSnapshot }) {
  return <footer className="entry-amount-summary" aria-label="报价金额"><dl><div><dt>未税净额</dt><dd>{pricing ? formatMoney(pricing.totals.base, input.currency) : '—'}</dd></div><div><dt>税额 · {input.tax || '待填写'}%</dt><dd>{pricing ? formatMoney(pricing.totals.tax, input.currency) : '—'}</dd></div><div><dt>已含优惠</dt><dd>{pricing ? formatMoney(pricing.totals.discount, input.currency) : '—'}</dd></div>{input.mode === 'recurring' && <div><dt>月度净额</dt><dd>{pricing ? formatMoney(pricing.totals.monthly, input.currency) : '—'}</dd></div>}</dl><div className="entry-contract-total"><span>含税合同金额</span><strong>{input.lines.length ? pricing ? formatMoney(pricing.totals.total, input.currency) : '待修正' : '—'}</strong></div></footer>;
}
