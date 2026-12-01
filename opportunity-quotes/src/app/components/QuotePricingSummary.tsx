import { formatMoney, type QuoteInput, type QuoteTotals } from '../../domain/quote.js';

/** 仅消费计价内核的分值；候选金额不覆盖当前工作报价。 */
export function QuotePricingSummary({ pricing, review, input }: { pricing?: QuoteTotals; review?: QuoteTotals; input: QuoteInput }) {
  const money = (amount?: string) => amount === undefined ? '待核价' : formatMoney(amount, input.currency);
  return <div className="quote-pricing-summary" aria-label="报价金额汇总">
    <dl><div><dt>优惠后未税合计</dt><dd>{money(pricing?.base)}</dd></div>
      <div><dt>税额 · {input.tax || '待确认'}%</dt><dd>{money(pricing?.tax)}</dd></div>
      <div className="quote-pricing-total"><dt>含税总额</dt><dd>{money(pricing?.total)}</dd></div></dl>
    {input.lines.some(line => line.included && line.kind === 'monthly') && <p>含 {input.months} 个月服务费用；月费明细按完整合同期计入合计。</p>}
    {input.lines.some(line => !line.included) && <p>选配项目未计入以上合计。</p>}
    {review && <p className="quote-pricing-proposal">本轮完整建议：{money(review.total)} · 采用后才更新工作报价</p>}
  </div>;
}
