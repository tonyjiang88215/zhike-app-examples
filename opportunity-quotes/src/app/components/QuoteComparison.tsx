import { compareQuotes, type ComparisonContext } from '../../domain/comparison.js';
import { formatMoney, type QuoteSnapshot } from '../../domain/quote.js';

export function QuoteComparison({ current, baseline, currentContext, baselineContext, currentCustomer }: { current: QuoteSnapshot; baseline: QuoteSnapshot; currentContext?: ComparisonContext; baselineContext?: ComparisonContext; currentCustomer?: string }) {
  const currency = current.input.currency, result = compareQuotes(current, baseline, currentContext, baselineContext);
  const difference = BigInt(baseline.totals.total) - BigInt(current.totals.total);
  const rows: { label: string; current: string; baseline: string }[] = [
    { label: '客户抬头', current: currentCustomer ?? current.document?.context.customer?.name ?? '未记录客户抬头', baseline: baseline.document?.context.customer?.name ?? '未记录客户抬头' },
    { label: '未税合同金额', current: formatMoney(current.totals.base, currency), baseline: formatMoney(baseline.totals.base, baseline.input.currency) },
    { label: '税率', current: `${current.input.tax}%`, baseline: `${baseline.input.tax}%` },
    { label: '有效期至', current: current.input.validUntil, baseline: baseline.input.validUntil },
    { label: '税额', current: formatMoney(current.totals.tax, currency), baseline: formatMoney(baseline.totals.tax, baseline.input.currency) },
    { label: '合同周期', current: current.input.lines.some(line => line.included && line.kind === 'monthly') ? `${current.input.months} 月` : '不涉及周期费用', baseline: baseline.input.lines.some(line => line.included && line.kind === 'monthly') ? `${baseline.input.months} 月` : '不涉及周期费用' },
    { label: '交付成果', current: current.input.deliverables ?? '', baseline: baseline.input.deliverables ?? '' },
    { label: '验收与确认', current: current.input.acceptance ?? '', baseline: baseline.input.acceptance ?? '' },
    { label: '范围排除', current: current.input.exclusions ?? '', baseline: baseline.input.exclusions ?? '' },
    { label: '交付安排', current: current.input.delivery, baseline: baseline.input.delivery },
    { label: '质保与支持', current: current.input.warranty, baseline: baseline.input.warranty },
    { label: '对客条款', current: current.input.note, baseline: baseline.input.note },
    ...result.rows.map(row => {
      const describe = (quote: QuoteSnapshot, line: typeof row.current) => {
        if (!line) return '未计入 / 无对应标的';
        const amount = quote.totals.lines.find(item => item.id === line.id)!;
        return `${line.name} · ${line.quantity} ${line.unit}\n${quote.input.currency} ${line.price} / ${line.unit}${line.kind === 'monthly' ? ' / 月' : ''} · 优惠 ${line.discount}%${line.tier ? `\n${quote.input.volumeMode === 'all' ? '整单档价' : '分段累进'} · ${line.tier.minimum} 起订 · 超过 ${line.tier.threshold} 单价 ${line.tier.abovePrice}` : ''}\n${line.description}\n净额 ${formatMoney(amount.net, quote.input.currency)}${line.kind === 'monthly' ? ' / 月' : ''}`;
      };
      return { label: (row.current ?? row.baseline)!.name, current: describe(current, row.current), baseline: describe(baseline, row.baseline) };
    }),
    ...Array.from({ length: Math.max(current.input.payments.length, baseline.input.payments.length) }, (_, index) => {
      const describe = (quote: QuoteSnapshot) => { const payment = quote.input.payments[index]; return payment ? `${payment.name} · ${payment.percent}% · ${quote.totals.payments[index] === undefined ? '待修正' : formatMoney(quote.totals.payments[index]!, quote.input.currency)}` : '无此阶段'; };
      return { label: `付款阶段 ${index + 1}`, current: describe(current), baseline: describe(baseline) };
    }),
  ];
  return <section className="comparison" aria-label="方案比较"><div className="comparison-heading"><h2>选方案，也看清差别</h2><p>当前编辑与{baseline.input.title}比较。金额、明细和商业条件一起核对。仅配对来源、规格与计价方式一致的唯一标的。</p></div><div className="comparison-scroll"><table><thead><tr><th>比较项</th><th className="current"><span>当前编辑</span><h3>{current.input.title}</h3><strong>{formatMoney(current.totals.total, currency)}</strong></th><th><span>已保存基准</span><h3>{baseline.input.title}</h3><strong>{formatMoney(baseline.totals.total, baseline.input.currency)}</strong></th></tr></thead><tbody>{rows.map((row, index) => <tr key={index} className={row.current === row.baseline ? '' : 'different'}><th>{row.label}</th><td>{row.current}</td><td>{row.baseline}</td></tr>)}</tbody></table></div><p className="comparison-footer">{result.comparable ? `基准方案较当前编辑${difference < 0n ? '减少' : '增加'} ${formatMoney(String(difference < 0n ? -difference : difference), currency)}` : `${result.reasons.join('、')}，仅并列核对，不计算总额差额。`}</p></section>;
}
