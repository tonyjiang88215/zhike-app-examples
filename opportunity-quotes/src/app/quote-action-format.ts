import { formatMoney } from '../domain/quote.js';
/** 金额差可为负；快照金额仍沿用只允许非负分值的原内核。 */
export function formatQuoteDelta(value: string, currency: 'CNY' | 'USD'): string {
  const amount = BigInt(value);
  return `${amount < 0n ? '−' : amount > 0n ? '+' : ''}${formatMoney(String(amount < 0n ? -amount : amount), currency)}`;
}
