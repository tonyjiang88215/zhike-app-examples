import type { QuoteLine, QuoteSnapshot } from './quote.js';
export interface ComparisonContext { opportunityId: string; customerId?: string }
/** 只配对语义相同且唯一的标的；重复项仅允许沿用原行身份，禁止凭顺序猜测。 */
export function compareQuotes(current: QuoteSnapshot, baseline: QuoteSnapshot, currentContext: ComparisonContext = { opportunityId: '' }, baselineContext: ComparisonContext = { opportunityId: '' }) {
  const left = current.input.lines.filter(line => line.included), right = baseline.input.lines.filter(line => line.included);
  const semantic = (line: QuoteLine) => JSON.stringify([line.name, line.description, line.unit, line.kind]);
  const key = (line: QuoteLine) => JSON.stringify([line.catalogItemId ?? null, semantic(line)]);
  const paired = new Set<string>();
  const rows: { current?: QuoteLine; baseline?: QuoteLine }[] = left.map(line => {
    const same = right.filter(other => key(line) === key(other));
    const lineage = same.find(other => other.id === line.id);
    const match = lineage ?? (same.length === 1 && left.filter(other => key(line) === key(other)).length === 1 ? same[0] : undefined);
    if (match) paired.add(match.id);
    return { current: line, ...(match ? { baseline: match } : {}) };
  });
  for (const line of right) if (!paired.has(line.id)) rows.push({ baseline: line });
  const reasons: string[] = [];
  if (current.input.currency !== baseline.input.currency) reasons.push('币种不同');
  const recurring = (snapshot: QuoteSnapshot) => snapshot.input.lines.some(line => line.included && line.kind === 'monthly');
  if (recurring(current) !== recurring(baseline) || recurring(current) && current.input.months !== baseline.input.months) reasons.push('合同周期口径不同');
  if (currentContext.opportunityId !== baselineContext.opportunityId) reasons.push('关联商机不同');
  if ((currentContext.customerId ?? '') !== (baselineContext.customerId ?? '')) reasons.push('客户抬头不同或缺少客户快照');
  return { rows, comparable: reasons.length === 0, reasons };
}
